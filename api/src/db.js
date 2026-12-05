import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import bcrypt from 'bcryptjs'

export const DEFAULT_INTERVALS = {
  sms: 900,
  gps: 300,
  networkSignal: 300,
  networkType: 300,
  battery: 600,
  wifiSignal: 300,
  wifiSsid: 60,
  publicIp: 900,
}

export const INTERVAL_KEYS = Object.keys(DEFAULT_INTERVALS)

export function openDb(sqlitePath) {
  fs.mkdirSync(path.dirname(path.resolve(sqlitePath)), { recursive: true })
  const db = new Database(sqlitePath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  migrate(db)
  return db
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_uid TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      api_key_hash TEXT NOT NULL,
      last_seen_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sms_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      provider_msg_id TEXT NOT NULL,
      address TEXT NOT NULL,
      name TEXT,
      body TEXT NOT NULL,
      flag TEXT NOT NULL DEFAULT 'plain',
      direction TEXT NOT NULL DEFAULT 'inbox',
      received_at TEXT NOT NULL,
      raw_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(device_id, provider_msg_id)
    );

    CREATE TABLE IF NOT EXISTS parsed_entities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sms_id INTEGER NOT NULL REFERENCES sms_messages(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      value TEXT NOT NULL,
      confidence REAL NOT NULL DEFAULT 1,
      meta_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS device_intervals (
      device_id INTEGER PRIMARY KEY REFERENCES devices(id) ON DELETE CASCADE,
      sms INTEGER NOT NULL DEFAULT 900,
      calls INTEGER NOT NULL DEFAULT 900,
      gps INTEGER NOT NULL DEFAULT 300,
      network_signal INTEGER NOT NULL DEFAULT 300,
      network_type INTEGER NOT NULL DEFAULT 300,
      battery INTEGER NOT NULL DEFAULT 600,
      wifi_signal INTEGER NOT NULL DEFAULT 300,
      wifi_ssid INTEGER NOT NULL DEFAULT 60,
      public_ip INTEGER NOT NULL DEFAULT 900,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_by TEXT NOT NULL DEFAULT 'web'
    );

    CREATE TABLE IF NOT EXISTS device_telemetry (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id INTEGER NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      payload_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS llm_provider (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      kind TEXT NOT NULL DEFAULT 'opencode-go',
      base_url TEXT NOT NULL DEFAULT 'https://opencode.ai/zen/go/v1',
      model TEXT NOT NULL DEFAULT '',
      api_key TEXT NOT NULL DEFAULT '',
      enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );

    CREATE TABLE IF NOT EXISTS ip_geo (
      ip TEXT PRIMARY KEY,
      country TEXT,
      country_code TEXT,
      isp TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_sms_received ON sms_messages(received_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sms_address ON sms_messages(address);
    CREATE INDEX IF NOT EXISTS idx_entities_type ON parsed_entities(type);
    CREATE INDEX IF NOT EXISTS idx_entities_value ON parsed_entities(value);
    CREATE INDEX IF NOT EXISTS idx_telemetry_lookup ON device_telemetry(device_id, kind, recorded_at DESC);
  `)

  db.exec('DROP INDEX IF EXISTS idx_calls_called')
  db.exec('DROP TABLE IF EXISTS call_logs')

  const userCols = db.prepare(`PRAGMA table_info(users)`).all().map((c) => c.name)
  if (!userCols.includes('role')) {
    db.exec(`ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'admin'`)
  }

  const smsCols = db.prepare(`PRAGMA table_info(sms_messages)`).all().map((c) => c.name)
  if (!smsCols.includes('name')) {
    db.exec(`ALTER TABLE sms_messages ADD COLUMN name TEXT`)
  }
  if (!smsCols.includes('flag')) {
    db.exec(`ALTER TABLE sms_messages ADD COLUMN flag TEXT NOT NULL DEFAULT 'plain'`)
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_sms_flag ON sms_messages(flag)')
  db.exec(`
    UPDATE sms_messages
    SET flag = CASE
      WHEN EXISTS (SELECT 1 FROM parsed_entities WHERE sms_id = sms_messages.id AND type = 'otp') THEN 'otp'
      WHEN EXISTS (SELECT 1 FROM parsed_entities WHERE sms_id = sms_messages.id AND type = 'amount') THEN 'money'
      WHEN EXISTS (SELECT 1 FROM parsed_entities WHERE sms_id = sms_messages.id AND type = 'url') THEN 'link'
      ELSE 'plain'
    END
    WHERE flag = 'plain'
      AND EXISTS (SELECT 1 FROM parsed_entities WHERE sms_id = sms_messages.id)
  `)
  db.prepare('INSERT OR IGNORE INTO llm_provider (id) VALUES (1)').run()

  const deviceCols = db.prepare(`PRAGMA table_info(devices)`).all().map((c) => c.name)
  if (!deviceCols.includes('os_version')) {
    db.exec(`ALTER TABLE devices ADD COLUMN os_version TEXT`)
  }

  const devices = db.prepare('SELECT id FROM devices').all()
  for (const d of devices) {
    ensureDeviceIntervals(db, d.id)
  }
}

export function purgeOldDataTelemetry(db) {
  const timeZone = process.env.RETENTION_TZ || 'Asia/Tehran'
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  })
  const today = Object.fromEntries(
    formatter.formatToParts(new Date()).map((part) => [part.type, part.value]),
  )
  const yesterdayMs = Date.UTC(Number(today.year), Number(today.month) - 1, Number(today.day)) - 86400000
  const yesterday = new Date(yesterdayMs)
  const localMidnight = Date.UTC(
    yesterday.getUTCFullYear(),
    yesterday.getUTCMonth(),
    yesterday.getUTCDate(),
  )
  let cutoffMs = localMidnight
  for (let i = 0; i < 3; i += 1) {
    const localParts = Object.fromEntries(
      formatter.formatToParts(new Date(cutoffMs)).map((part) => [part.type, part.value]),
    )
    const representedMs = Date.UTC(
      Number(localParts.year),
      Number(localParts.month) - 1,
      Number(localParts.day),
      Number(localParts.hour),
      Number(localParts.minute),
      Number(localParts.second),
    )
    cutoffMs = localMidnight - (representedMs - cutoffMs)
  }
  const cutoff = new Date(cutoffMs).toISOString()
  const result = db.prepare(`
    DELETE FROM device_telemetry
    WHERE kind IN ('network_signal', 'network_type', 'battery', 'wifi')
      AND recorded_at < ?
  `).run(cutoff)
  return result.changes
}

export function ensureDeviceIntervals(db, deviceId) {
  const existing = db.prepare('SELECT device_id FROM device_intervals WHERE device_id = ?').get(deviceId)
  if (existing) return
  db.prepare(
    `INSERT INTO device_intervals (
      device_id, sms, calls, gps, network_signal, network_type, battery,
      wifi_signal, wifi_ssid, public_ip, updated_at, updated_by
    ) VALUES (?, 900, 900, 300, 300, 300, 600, 300, 60, 900, datetime('now'), 'web')`,
  ).run(deviceId)
}

export function rowToIntervals(row) {
  if (!row) return null
  return {
    sms: row.sms,
    gps: row.gps,
    networkSignal: row.network_signal,
    networkType: row.network_type,
    battery: row.battery,
    wifiSignal: row.wifi_signal,
    wifiSsid: row.wifi_ssid,
    publicIp: row.public_ip,
    updatedAt: toIso(row.updated_at),
    updatedBy: row.updated_by,
  }
}

function toIso(sqliteTs) {
  if (!sqliteTs) return new Date().toISOString()
  if (String(sqliteTs).includes('T')) return String(sqliteTs)
  return `${String(sqliteTs).replace(' ', 'T')}Z`
}

export function parseIntervalBody(body) {
  const out = {}
  for (const key of INTERVAL_KEYS) {
    const v = body?.[key]
    const n = Number(v)
    if (!Number.isFinite(n) || n < 60 || n > 86400) {
      return { error: `invalid_interval_${key}` }
    }
    out[key] = Math.floor(n)
  }
  return { intervals: out }
}

export function getIntervals(db, deviceId) {
  ensureDeviceIntervals(db, deviceId)
  const row = db.prepare('SELECT * FROM device_intervals WHERE device_id = ?').get(deviceId)
  return rowToIntervals(row)
}

export function putIntervals(db, deviceId, intervals, updatedBy) {
  ensureDeviceIntervals(db, deviceId)
  db.prepare(
    `UPDATE device_intervals SET
      sms = ?, calls = 900, gps = ?, network_signal = ?, network_type = ?,
      battery = ?, wifi_signal = ?, wifi_ssid = ?, public_ip = ?,
      updated_at = datetime('now'), updated_by = ?
     WHERE device_id = ?`,
  ).run(
    intervals.sms,
    intervals.gps,
    intervals.networkSignal,
    intervals.networkType,
    intervals.battery,
    intervals.wifiSignal,
    intervals.wifiSsid,
    intervals.publicIp,
    updatedBy,
    deviceId,
  )
  return getIntervals(db, deviceId)
}

export function seedAdmin(db, username, password) {
  const row = db.prepare('SELECT id FROM users WHERE username = ?').get(username)
  if (row) return
  const password_hash = bcrypt.hashSync(password, 10)
  db.prepare('INSERT INTO users (username, password_hash, role) VALUES (?, ?, ?)').run(
    username,
    password_hash,
    'admin',
  )
}

export function getAppSettings(db) {
  const rows = db.prepare('SELECT key, value FROM app_settings').all()
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]))
  const defaultDeviceId = map.defaultDeviceId ? Number(map.defaultDeviceId) : null
  return {
    defaultDeviceId: Number.isFinite(defaultDeviceId) && defaultDeviceId !== 0 ? defaultDeviceId : null,
  }
}

export function putAppSettings(db, patch) {
  if (Object.prototype.hasOwnProperty.call(patch, 'defaultDeviceId')) {
    const raw = patch.defaultDeviceId
    if (raw === null || raw === '' || raw === undefined) {
      db.prepare('DELETE FROM app_settings WHERE key = ?').run('defaultDeviceId')
    } else {
      const id = Number(raw)
      if (!Number.isInteger(id) || id <= 0) return { error: 'invalid_default_device' }
      const device = db.prepare('SELECT id FROM devices WHERE id = ?').get(id)
      if (!device) return { error: 'device_not_found' }
      db.prepare(
        'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).run('defaultDeviceId', String(id))
    }
  }
  return getAppSettings(db)
}

export function getIpGeo(db, ip) {
  return db.prepare('SELECT * FROM ip_geo WHERE ip = ?').get(ip) ?? null
}

export function putIpGeo(db, ip, geo) {
  db.prepare(
    `INSERT INTO ip_geo (ip, country, country_code, isp, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(ip) DO UPDATE SET
       country = excluded.country,
       country_code = excluded.country_code,
       isp = excluded.isp,
       updated_at = excluded.updated_at`,
  ).run(ip, geo.country ?? null, geo.countryCode ?? null, geo.isp ?? null)
}

