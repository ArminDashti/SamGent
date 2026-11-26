export type TelemetryRow = {
  recordedAt: string
  payload: Record<string, unknown>
}

const NETWORK_TYPE_COLORS = {
  fiveG: '#8b5cf6',
  fourG: '#3b82f6',
  threeG: '#14b8a6',
  twoG: '#f59e0b',
  unknown: '#94a3b8',
} as const

const SSID_COLORS = [
  '#38bdf8',
  '#34d399',
  '#f472b6',
  '#fbbf24',
  '#a78bfa',
  '#fb7185',
  '#2dd4bf',
  '#c084fc',
] as const

export function readNumber(payload: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = payload[key]
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value === 'string' && value.trim()) {
      const parsed = Number(value)
      if (Number.isFinite(parsed)) return parsed
    }
  }
  return null
}

export function readText(payload: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = payload[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return null
}

export function getSimSlot(payload: Record<string, unknown>): number {
  return readNumber(payload, 'simSlot') ?? 0
}

export function getGpsCoordinates(payload: Record<string, unknown>): { latitude: number; longitude: number } | null {
  const latitude = readNumber(payload, 'latitude', 'lat')
  const longitude = readNumber(payload, 'longitude', 'lng', 'lon')
  if (latitude == null || longitude == null || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

export function getNetworkTypeColor(value: unknown): string {
  if (typeof value !== 'string') return NETWORK_TYPE_COLORS.unknown
  const type = value.toUpperCase()
  if (type.includes('5G')) return NETWORK_TYPE_COLORS.fiveG
  if (type.includes('4G') || type.includes('LTE')) return NETWORK_TYPE_COLORS.fourG
  if (type.includes('3G') || type.includes('HSPA') || type.includes('UMTS')) {
    return NETWORK_TYPE_COLORS.threeG
  }
  if (type.includes('2G') || type.includes('GPRS') || type.includes('EDGE')) {
    return NETWORK_TYPE_COLORS.twoG
  }
  return NETWORK_TYPE_COLORS.unknown
}

export function getSignalColor(signal: TelemetryRow, networkTypes: TelemetryRow[]): string {
  const directType = readText(signal.payload, 'networkType')
  if (directType) return getNetworkTypeColor(directType)

  const signalTime = Date.parse(signal.recordedAt)
  if (!Number.isFinite(signalTime)) return NETWORK_TYPE_COLORS.unknown

  const signalSlot = getSimSlot(signal.payload)
  const nearest = networkTypes.reduce<{ type: string; distance: number } | null>((current, sample) => {
    const sampleType = readText(sample.payload, 'networkType', 'type')
    const sampleTime = Date.parse(sample.recordedAt)
    if (!sampleType || !Number.isFinite(sampleTime) || getSimSlot(sample.payload) !== signalSlot) return current

    const distance = Math.abs(sampleTime - signalTime)
    if (distance > 15 * 60 * 1000 || (current && current.distance <= distance)) return current
    return { type: sampleType, distance }
  }, null)

  return getNetworkTypeColor(nearest?.type)
}

export function getSsidColor(ssid: string): string {
  let hash = 0
  for (const character of ssid) hash = (hash * 31 + character.charCodeAt(0)) >>> 0
  return SSID_COLORS[hash % SSID_COLORS.length]
}
