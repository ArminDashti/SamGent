import assert from 'node:assert/strict'
import test from 'node:test'
import {
  getGpsCoordinates,
  getNetworkTypeColor,
  getSignalColor,
  getSimSlot,
  getSsidColor,
  readNumber,
  readText,
} from '../src/lib/telemetry-data.ts'

test('numeric payload values accept finite numbers and numeric strings', () => {
  assert.equal(readNumber({ dbm: '-74' }, 'dbm'), -74)
  assert.equal(readNumber({ dbm: Number.NaN }, 'dbm'), null)
})

test('text payload values return the first non-empty string', () => {
  assert.equal(readText({ ssid: '', name: 'Office' }, 'ssid', 'name'), 'Office')
})

test('missing SIM slots fall back to the first SIM', () => {
  assert.equal(getSimSlot({}), 0)
  assert.equal(getSimSlot({ simSlot: '1' }), 1)
})

test('GPS coordinates accept supported fields and reject out-of-range values', () => {
  assert.deepEqual(getGpsCoordinates({ latitude: '35.7', longitude: '51.4' }), {
    latitude: 35.7,
    longitude: 51.4,
  })
  assert.equal(getGpsCoordinates({ lat: 91, lng: 51.4 }), null)
})

test('network type labels map to the specified chart colors', () => {
  assert.equal(getNetworkTypeColor('5G NR'), '#8b5cf6')
  assert.equal(getNetworkTypeColor('LTE+'), '#3b82f6')
  assert.equal(getNetworkTypeColor('UMTS'), '#14b8a6')
  assert.equal(getNetworkTypeColor('EDGE'), '#f59e0b')
  assert.equal(getNetworkTypeColor('unknown'), '#94a3b8')
})

test('signal colors prefer payload type then nearest same-SIM sample within fifteen minutes', () => {
  const signal = {
    recordedAt: '2026-11-26T10:00:00.000Z',
    payload: { simSlot: 1 },
  }
  const networkTypes = [
    { recordedAt: '2026-11-26T09:55:00.000Z', payload: { simSlot: 1, networkType: 'LTE' } },
    { recordedAt: '2026-11-26T10:01:00.000Z', payload: { simSlot: 0, networkType: '5G' } },
    { recordedAt: '2026-11-26T10:20:00.000Z', payload: { simSlot: 1, networkType: 'EDGE' } },
  ]

  assert.equal(getSignalColor(signal, networkTypes), '#3b82f6')
  assert.equal(
    getSignalColor({ ...signal, payload: { ...signal.payload, networkType: '5G NR' } }, networkTypes),
    '#8b5cf6',
  )
})

test('SSID colors are stable for the same network name', () => {
  const color = getSsidColor('Office Wi-Fi')

  assert.match(color, /^#[0-9a-f]{6}$/i)
  assert.equal(color, getSsidColor('Office Wi-Fi'))
  assert.notEqual(color, getSsidColor('Guest Wi-Fi'))
})
