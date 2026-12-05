import Fastify from 'fastify'
import cors from '@fastify/cors'
import jwt from '@fastify/jwt'
import {
  openDb,
  seedAdmin,
  ensureDeviceIntervals,
  getIntervals,
  putIntervals,
  parseIntervalBody,
  purgeOldDataTelemetry,
  getAppSettings,
  putAppSettings,
  getIpGeo,
  putIpGeo,
} from './db.js'
import { verifyPassword, hashSecret, newApiKey, newDeviceUid } from './auth.js'
import { flagForEntities, parseSms } from './parsers/sms.js'
import { getProvider, putProvider, testProvider } from './provider.js'

const PORT = Number(process.env.PORT || 3980)
const SQLITE_PATH = process.env.SQLITE_PATH || './data/samgent.db'
const JWT_SECRET = process.env.JWT_SECRET || 'samgent-dev-jwt-change-me'
const ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin@samgent.local'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin@samgent.local'
const CORS_ORIGIN = process.env.CORS_ORIGIN || true

const db = openDb(SQLITE_PATH)
seedAdmin(db, ADMIN_USERNAME, ADMIN_PASSWORD)
const bootPurged = purgeOldDataTelemetry(db)
if (bootPurged > 0) console.info(`Purged ${bootPurged} expired data telemetry rows`)

const app = Fastify({ logger: true })
await app.register(cors, { origin: CORS_ORIGIN === 'true' ? true : CORS_ORIGIN })
await app.register(jwt, { secret: JWT_SECRET })

app.decorate('authenticate', async (request, reply) => {
  try {
    await request.jwtVerify()
  } catch {
    return reply.code(401).send({ error: 'unauthorized' })
  }
})

function requireDevice(request, reply) {
  const key = request.headers['x-device-key']
  if (!key || typeof key !== 'string') {
    reply.code(401).send({ error: 'missing_device_key' })
    return null
  }
  const devices = db.prepare('SELECT * FROM devices').all()
  for (const d of devices) {
    if (verifyPassword(key, d.api_key_hash)) return d
  }
  reply.code(401).send({ error: 'invalid_device_key' })
  return null
}

function clientUpdatedAtMs(value) {
  if (value == null || value === '') return null
  const ms = Date.parse(String(value))
  return Number.isFinite(ms) ? ms : null
}

function applyIntervalPut(deviceId, body, updatedBy, reply) {
  const parsed = parseIntervalBody(body)
  if (parsed.error) {
    reply.code(400).send({ error: parsed.error })
    return null
  }
  const current = getIntervals(db, deviceId)
  const clientMs = clientUpdatedAtMs(body?.updatedAt)
  const serverMs = clientUpdatedAtMs(current.updatedAt) ?? 0
  if (clientMs != null && clientMs < serverMs) {
    reply.code(409).send({ error: 'stale_config', ...current })
    return null
  }
  return putIntervals(db, deviceId, parsed.intervals, updatedBy)
}

function deviceProviderSummary() {
  const { kind, baseUrl, model, enabled, updatedAt, hasKey } = getProvider(db)
  return { kind, baseUrl, model, enabled, updatedAt, hasKey }
}

function appendIsoRange(clauses, params, column, from, to) {
  if (from && typeof from === 'string') {
    clauses.push(` AND ${column} >= ?`)
    params.push(from)
  }
  if (to && typeof to === 'string') {
    clauses.push(` AND ${column} < ?`)
    params.push(to)
  }
}

function insertTelemetryRows(deviceId, kind, items) {
  if (!Array.isArray(items) || items.length === 0) return 0
  const insert = db.prepare(
    `INSERT INTO device_telemetry (device_id, kind, recorded_at, payload_json)
     VALUES (?, ?, ?, ?)`,
  )
  let n = 0
  for (const item of items) {
    if (!item || typeof item !== 'object') continue
    const recordedAt = String(item.recordedAt || new Date().toISOString())
    insert.run(deviceId, kind, recordedAt, JSON.stringify(item))
    n += 1
  }
  return n
}

app.get('/health', async () => ({ ok: true }))

app.post('/v1/auth/login', async (request, reply) => {
  const { username, password } = request.body || {}
  if (!username || !password) return reply.code(400).send({ error: 'username_password_required' })
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username)
  if (!user || !verifyPassword(password, user.password_hash)) {
    return reply.code(401).send({ error: 'invalid_credentials' })
  }
  const token = app.jwt.sign({ sub: user.id, username: user.username }, { expiresIn: '7d' })
  return { token, username: user.username, role: user.role }
})

app.get('/v1/devices', { preHandler: [app.authenticate] }, async () => {
  return db
    .prepare(
      `SELECT id, device_uid AS deviceUid, label, os_version AS osVersion,
              last_seen_at AS lastSeenAt, created_at AS createdAt FROM devices ORDER BY id DESC`,
    )
    .all()
})

app.post('/v1/devices', { preHandler: [app.authenticate] }, async (request, reply) => {
  const { label } = request.body || {}
  if (!label || typeof label !== 'string' || !label.trim()) {
    return reply.code(400).send({ error: 'label_required' })
  }
  const deviceUid = newDeviceUid()
  const apiKey = newApiKey()
  const apiKeyHash = hashSecret(apiKey)
  try {
    const info = db
      .prepare(
        `INSERT INTO devices (device_uid, label, api_key_hash, last_seen_at) VALUES (?, ?, ?, datetime('now'))`,
      )
      .run(deviceUid, label.trim(), apiKeyHash)
    const id = Number(info.lastInsertRowid)
    ensureDeviceIntervals(db, id)
    return {
      id,
      deviceUid,
      label: label.trim(),
      apiKey,
    }
  } catch (err) {
    request.log.error(err)
    return reply.code(500).send({ error: 'create_device_failed' })
  }
})

app.post('/v1/devices/:id/rotate', { preHandler: [app.authenticate] }, async (request, reply) => {
  const id = Number(request.params.id)
  if (!Number.isInteger(id) || id < 1) return reply.code(400).send({ error: 'invalid_device_id' })
  const row = db.prepare('SELECT id, device_uid AS deviceUid, label FROM devices WHERE id = ?').get(id)
  if (!row) return reply.code(404).send({ error: 'device_not_found' })
  const apiKey = newApiKey()
  const apiKeyHash = hashSecret(apiKey)
  db.prepare(`UPDATE devices SET api_key_hash = ? WHERE id = ?`).run(apiKeyHash, id)
  return { id: row.id, deviceUid: row.deviceUid, label: row.label, apiKey }
})

app.delete('/v1/devices/:id', { preHandler: [app.authenticate] }, async (request, reply) => {
  const id = Number(request.params.id)
  if (!Number.isInteger(id) || id < 1) return reply.code(400).send({ error: 'invalid_device_id' })
  const row = db.prepare('SELECT id FROM devices WHERE id = ?').get(id)
  if (!row) return reply.code(404).send({ error: 'device_not_found' })
  const result = db.prepare('DELETE FROM devices WHERE id = ?').run(id)
  if (getAppSettings(db).defaultDeviceId === id) {
    db.prepare('DELETE FROM app_settings WHERE key = ?').run('defaultDeviceId')
  }
  return { deleted: result.changes > 0, id }
})

app.get('/v1/settings', { preHandler: [app.authenticate] }, async () => getAppSettings(db))

app.put('/v1/settings', { preHandler: [app.authenticate] }, async (request, reply) => {
  const result = putAppSettings(db, request.body || {})
  if (result.error) {
    const code = result.error === 'device_not_found' ? 404 : 400
    return reply.code(code).send({ error: result.error })
  }
  return result
})

app.delete('/v1/sms', { preHandler: [app.authenticate] }, async () => {
  const result = db.prepare('DELETE FROM sms_messages').run()
  return { deleted: result.changes }
})

app.get('/v1/ip-info', { preHandler: [app.authenticate] }, async (request, reply) => {
  const ip = String(request.query?.ip || '').trim()
  if (!/^[0-9a-fA-F:.]{3,45}$/.test(ip)) return reply.code(400).send({ error: 'invalid_ip' })
  const cached = getIpGeo(db, ip)
  const fresh =
    cached && Date.now() - Date.parse(`${cached.updated_at.replace(' ', 'T')}Z`) < 30 * 86400000
  if (fresh) {
    return { ip, country: cached.country, countryCode: cached.country_code, isp: cached.isp }
  }
  try {
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: AbortSignal.timeout(6000),
    })
    const body = await res.json()
    if (!res.ok || body?.success === false) {
      return {
        ip,
        country: cached?.country ?? null,
        countryCode: cached?.country_code ?? null,
        isp: cached?.isp ?? null,
      }
    }
    const geo = {
      country: typeof body.country === 'string' ? body.country : null,
      countryCode: typeof body.country_code === 'string' ? body.country_code : null,
      isp: typeof body.connection?.isp === 'string' ? body.connection.isp : null,
    }
    putIpGeo(db, ip, geo)
    return { ip, ...geo }
  } catch {
    return {
      ip,
      country: cached?.country ?? null,
      countryCode: cached?.country_code ?? null,
      isp: cached?.isp ?? null,
    }
  }
})

app.get('/v1/devices/:id/intervals', { preHandler: [app.authenticate] }, async (request, reply) => {
  const id = Number(request.params.id)
  if (!Number.isInteger(id) || id < 1) return reply.code(400).send({ error: 'invalid_device_id' })
  const row = db.prepare('SELECT id FROM devices WHERE id = ?').get(id)
  if (!row) return reply.code(404).send({ error: 'device_not_found' })
  return getIntervals(db, id)
})

app.put('/v1/devices/:id/intervals', { preHandler: [app.authenticate] }, async (request, reply) => {
  const id = Number(request.params.id)
  if (!Number.isInteger(id) || id < 1) return reply.code(400).send({ error: 'invalid_device_id' })
  const row = db.prepare('SELECT id FROM devices WHERE id = ?').get(id)
  if (!row) return reply.code(404).send({ error: 'device_not_found' })
  const result = applyIntervalPut(id, request.body || {}, 'web', reply)
  if (!result) return
  return result
})

app.get('/v1/device/config', async (request, reply) => {
  const device = requireDevice(request, reply)
  if (!device) return
  return { ...getIntervals(db, device.id), provider: deviceProviderSummary() }
})

app.put('/v1/device/config', async (request, reply) => {
  const device = requireDevice(request, reply)
  if (!device) return
  const result = applyIntervalPut(device.id, request.body || {}, 'device', reply)
  if (!result) return
  return result
})

app.get('/v1/provider', { preHandler: [app.authenticate] }, async () => getProvider(db))

app.put('/v1/provider', { preHandler: [app.authenticate] }, async (request, reply) => {
  const body = request.body || {}
  if (body.baseUrl != null && (typeof body.baseUrl !== 'string' || !body.baseUrl.startsWith('http'))) {
    return reply.code(400).send({ error: 'invalid_base_url' })
  }
  return putProvider(db, { ...body, kind: 'opencode-go' })
})

app.post('/v1/provider/test', { preHandler: [app.authenticate] }, async () => testProvider(db))

app.get('/v1/device/whoami', async (request, reply) => {
  const device = requireDevice(request, reply)
  if (!device) return
  const cf = request.headers['cf-connecting-ip']
  const xff = request.headers['x-forwarded-for']
  const ip =
    (typeof cf === 'string' && cf.trim()) ||
    (typeof xff === 'string' && xff.split(',')[0].trim()) ||
    request.ip
  return { ip, recordedAt: new Date().toISOString() }
})

app.get('/v1/device/provider', async (request, reply) => {
  const device = requireDevice(request, reply)
  if (!device) return
  return deviceProviderSummary()
})

app.post('/v1/device/provider/test', async (request, reply) => {
  const device = requireDevice(request, reply)
  if (!device) return
  return testProvider(db)
})

app.post('/v1/ingest', async (request, reply) => {
  const device = requireDevice(request, reply)
  if (!device) return

  const body = request.body || {}
  const {
    sms = [],
    gps = [],
    networkSignal = [],
    networkType = [],
    battery = [],
    wifi = [],
    publicIp = [],
  } = body

  if (!Array.isArray(sms)) {
    return reply.code(400).send({ error: 'sms_must_be_array' })
  }
  for (const [name, arr] of [
    ['gps', gps],
    ['networkSignal', networkSignal],
    ['networkType', networkType],
    ['battery', battery],
    ['wifi', wifi],
    ['publicIp', publicIp],
  ]) {
    if (!Array.isArray(arr)) {
      return reply.code(400).send({ error: `${name}_must_be_array` })
    }
  }

  const insertSms = db.prepare(`
    INSERT OR IGNORE INTO sms_messages
      (device_id, provider_msg_id, address, name, body, flag, direction, received_at, raw_json)
    VALUES (@device_id, @provider_msg_id, @address, @name, @body, @flag, @direction, @received_at, @raw_json)
  `)
  const insertEntity = db.prepare(`
    INSERT INTO parsed_entities (sms_id, type, value, confidence, meta_json)
    VALUES (?, ?, ?, ?, ?)
  `)
  const touch = db.prepare(`UPDATE devices SET last_seen_at = datetime('now') WHERE id = ?`)

  let smsInserted = 0
  let entitiesInserted = 0
  let gpsInserted = 0
  let networkSignalInserted = 0
  let networkTypeInserted = 0
  let batteryInserted = 0
  let wifiInserted = 0
  let publicIpInserted = 0

  const osVersion = body?.deviceInfo?.osVersion
  if (osVersion && typeof osVersion === 'string' && osVersion.trim()) {
    db.prepare(`UPDATE devices SET os_version = ? WHERE id = ?`).run(osVersion.trim(), device.id)
  }

  const tx = db.transaction(() => {
    touch.run(device.id)
    for (const item of sms) {
      const provider_msg_id = String(item.providerMsgId || item.id || '')
      const address = String(item.address || '')
      const smsBody = String(item.body || '')
      const name = typeof item.name === 'string' ? item.name : null
      const received_at = String(item.receivedAt || new Date().toISOString())
      const direction = String(item.direction || 'inbox')
      if (direction !== 'inbox') continue
      if (!provider_msg_id || !address) continue
      const entities = parseSms({ address, body: smsBody })
      const result = insertSms.run({
        device_id: device.id,
        provider_msg_id,
        address,
        name,
        body: smsBody,
        flag: flagForEntities(entities),
        direction,
        received_at,
        raw_json: JSON.stringify(item),
      })
      if (result.changes === 0) continue
      smsInserted += 1
      const smsId = Number(result.lastInsertRowid)
      for (const ent of entities) {
        insertEntity.run(
          smsId,
          ent.type,
          ent.value,
          ent.confidence ?? 1,
          ent.meta ? JSON.stringify(ent.meta) : null,
        )
        entitiesInserted += 1
      }
    }
    gpsInserted = insertTelemetryRows(device.id, 'gps', gps)
    networkSignalInserted = insertTelemetryRows(device.id, 'network_signal', networkSignal)
    networkTypeInserted = insertTelemetryRows(device.id, 'network_type', networkType)
    batteryInserted = insertTelemetryRows(device.id, 'battery', battery)
    wifiInserted = insertTelemetryRows(device.id, 'wifi', wifi)
    publicIpInserted = insertTelemetryRows(device.id, 'public_ip', publicIp)
  })

  tx()
  const purged = purgeOldDataTelemetry(db)
  if (purged > 0) request.log.info(`Purged ${purged} expired data telemetry rows`)
  return {
    ok: true,
    smsInserted,
    entitiesInserted,
    gpsInserted,
    networkSignalInserted,
    networkTypeInserted,
    batteryInserted,
    wifiInserted,
    publicIpInserted,
  }
})

app.get('/v1/summary', { preHandler: [app.authenticate] }, async (request) => {
  const { deviceId, from, to } = request.query || {}
  const id = deviceId ? Number(deviceId) : null
  const clauses = []
  const params = []
  if (id != null && Number.isInteger(id) && id > 0) {
    clauses.push(' AND device_id = ?')
    params.push(id)
  }

  const smsClauses = [...clauses]
  const smsParams = [...params]
  appendIsoRange(smsClauses, smsParams, 'received_at', from, to)
  const sms =
    db.prepare(`SELECT COUNT(*) AS n FROM sms_messages WHERE 1=1${smsClauses.join('')}`).get(...smsParams)?.n ?? 0

  const telClauses = [...clauses]
  const telParams = [...params]
  appendIsoRange(telClauses, telParams, 'recorded_at', from, to)
  const telemetryRows = db
    .prepare(
      `SELECT kind, COUNT(*) AS n FROM device_telemetry WHERE 1=1${telClauses.join('')} GROUP BY kind ORDER BY kind`,
    )
    .all(...telParams)
  const telemetry = Object.fromEntries(telemetryRows.map((r) => [r.kind, Number(r.n)]))
  return { sms: Number(sms), telemetry }
})

app.get('/v1/telemetry', { preHandler: [app.authenticate] }, async (request) => {
  const { deviceId, kind, kinds, from, to, limit = '100' } = request.query || {}
  const lim = Math.min(Number(limit) || 100, 5000)
  let sql = `
    SELECT t.id, t.device_id AS deviceId, d.label AS deviceLabel, t.kind,
           t.recorded_at AS recordedAt, t.payload_json AS payloadJson
    FROM device_telemetry t
    JOIN devices d ON d.id = t.device_id
    WHERE 1=1`
  const params = []
  if (deviceId) {
    sql += ' AND t.device_id = ?'
    params.push(Number(deviceId))
  }
  if (kind) {
    sql += ' AND t.kind = ?'
    params.push(String(kind))
  }
  const kindList = typeof kinds === 'string' ? kinds.split(',').map((value) => value.trim()).filter(Boolean) : []
  if (kindList.length > 0) {
    sql += ` AND t.kind IN (${kindList.map(() => '?').join(', ')})`
    params.push(...kindList)
  }
  const rangeClauses = []
  appendIsoRange(rangeClauses, params, 't.recorded_at', from, to)
  sql += rangeClauses.join('')
  sql += ' ORDER BY t.recorded_at DESC LIMIT ?'
  params.push(lim)
  return db.prepare(sql).all(...params).map((row) => {
    let payload = null
    try {
      payload = JSON.parse(row.payloadJson)
    } catch {
      payload = row.payloadJson
    }
    return {
      id: row.id,
      deviceId: row.deviceId,
      deviceLabel: row.deviceLabel,
      kind: row.kind,
      recordedAt: row.recordedAt,
      payload,
    }
  })
})

app.get('/v1/sms', { preHandler: [app.authenticate] }, async (request) => {
  const { deviceId, q, from, to, limit = '500' } = request.query || {}
  const lim = Math.min(Number(limit) || 500, 5000)
  let sql = `
    SELECT s.id, s.device_id AS deviceId, d.label AS deviceLabel, s.name, s.address,
           s.body, s.flag, s.direction, s.received_at AS receivedAt
    FROM sms_messages s
    JOIN devices d ON d.id = s.device_id
    WHERE 1=1`
  const params = []
  if (deviceId) {
    sql += ' AND s.device_id = ?'
    params.push(Number(deviceId))
  }
  if (q) {
    sql += ' AND (s.address LIKE ? OR s.body LIKE ? OR s.name LIKE ?)'
    params.push(`%${q}%`, `%${q}%`, `%${q}%`)
  }
  const rangeClauses = []
  appendIsoRange(rangeClauses, params, 's.received_at', from, to)
  sql += rangeClauses.join('')
  sql += ' ORDER BY s.received_at DESC LIMIT ?'
  params.push(lim)
  return db.prepare(sql).all(...params)
})

app.get('/v1/entities', { preHandler: [app.authenticate] }, async (request) => {
  const { type, q, limit = '100' } = request.query || {}
  const lim = Math.min(Number(limit) || 100, 500)
  let sql = `
    SELECT e.id, e.sms_id AS smsId, e.type, e.value, e.confidence,
           s.address, s.body, s.received_at AS receivedAt, d.label AS deviceLabel
    FROM parsed_entities e
    JOIN sms_messages s ON s.id = e.sms_id
    JOIN devices d ON d.id = s.device_id
    WHERE 1=1`
  const params = []
  if (type) {
    sql += ' AND e.type = ?'
    params.push(String(type))
  }
  if (q) {
    sql += ' AND e.value LIKE ?'
    params.push(`%${q}%`)
  }
  sql += ' ORDER BY e.id DESC LIMIT ?'
  params.push(lim)
  return db.prepare(sql).all(...params)
})

app.get('/v1/search', { preHandler: [app.authenticate] }, async (request) => {
  const q = String(request.query?.q || '').trim()
  if (!q) return { sms: [], entities: [] }
  const like = `%${q}%`
  const sms = db
    .prepare(
      `SELECT id, address, body, received_at AS receivedAt FROM sms_messages
       WHERE body LIKE ? OR address LIKE ? ORDER BY received_at DESC LIMIT 50`,
    )
    .all(like, like)
  const entities = db
    .prepare(
      `SELECT id, type, value, sms_id AS smsId FROM parsed_entities
       WHERE value LIKE ? ORDER BY id DESC LIMIT 50`,
    )
    .all(like)
  return { sms, entities }
})

app.listen({ port: PORT, host: '0.0.0.0' }).catch((err) => {
  app.log.error(err)
  process.exit(1)
})
