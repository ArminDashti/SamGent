export const TELEMETRY_KINDS = [
  { slug: 'gps', apiKind: 'gps', summaryKinds: ['gps'], label: 'GPS' },
  {
    slug: 'data',
    apiKind: 'network_signal',
    summaryKinds: ['network_signal', 'network_type', 'battery', 'wifi'],
    label: 'Data',
  },
  { slug: 'ips', apiKind: 'public_ip', summaryKinds: ['public_ip'], label: 'IPs' },
] as const

export type TelemetrySlug = (typeof TELEMETRY_KINDS)[number]['slug']

export function apiKindFromSlug(slug: string | undefined): string | null {
  const row = TELEMETRY_KINDS.find((k) => k.slug === slug)
  return row?.apiKind ?? null
}

export function slugFromApiKind(kind: string): string {
  const row = TELEMETRY_KINDS.find((k) => k.summaryKinds.some((summaryKind) => summaryKind === kind))
  return row?.slug ?? kind
}
