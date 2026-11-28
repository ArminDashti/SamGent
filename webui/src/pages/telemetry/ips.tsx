import { useEffect, useMemo, useState } from 'react'
import { DataTable } from '@/components/data-table'
import { TimeRangeBar } from '@/components/time-range-bar'
import { api } from '@/lib/api'
import { formatTimestamp, rangeForPreset, type TimeRangePreset } from '@/lib/time-ranges'
import { readText } from '@/lib/telemetry-data'
import { useDefaultDevice } from '@/lib/use-default-device'

type Row = Awaited<ReturnType<typeof api.telemetry>>[number]
type Geo = { country: string | null; countryCode: string | null; isp: string | null }
type IpChange = {
  id: number
  ip: string
  detectedAt: string
}

function isPrivateIp(ip: string) {
  return (
    /^10\./.test(ip) ||
    /^192\.168\./.test(ip) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    /^127\./.test(ip) ||
    /^169\.254\./.test(ip) ||
    ip === '::1' ||
    /^f[cd]/i.test(ip)
  )
}

function toIpChanges(rows: Row[]): IpChange[] {
  const byDevice = new Map<number, Row[]>()
  for (const row of rows) {
    if (row.kind !== 'public_ip') continue
    const ip = readText(row.payload, 'ip', 'publicIp')
    if (!ip) continue
    const list = byDevice.get(row.deviceId)
    if (list) list.push(row)
    else byDevice.set(row.deviceId, [row])
  }

  const changes: IpChange[] = []
  for (const list of byDevice.values()) {
    list.sort((first, second) => Date.parse(first.recordedAt) - Date.parse(second.recordedAt))
    let previousIp: string | null = null
    for (const row of list) {
      const ip = readText(row.payload, 'ip', 'publicIp')
      if (!ip || ip === previousIp) continue
      previousIp = ip
      changes.push({ id: row.id, ip, detectedAt: row.recordedAt })
    }
  }

  return changes.sort((first, second) => Date.parse(second.detectedAt) - Date.parse(first.detectedAt))
}

export function IpsTelemetryPage() {
  const { deviceId } = useDefaultDevice()
  const [preset, setPreset] = useState<TimeRangePreset>('today')
  const [changes, setChanges] = useState<IpChange[]>([])
  const [geo, setGeo] = useState<Record<string, Geo>>({})
  const [error, setError] = useState<string | null>(null)
  const range = useMemo(() => rangeForPreset(preset), [preset])

  useEffect(() => {
    setError(null)
    api
      .telemetry({
        kind: 'public_ip',
        deviceId: deviceId || undefined,
        ...range,
        limit: 5000,
      })
      .then((samples) => setChanges(toIpChanges(samples)))
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'))
  }, [deviceId, range])

  const uniqueIps = useMemo(() => [...new Set(changes.map((change) => change.ip))], [changes])

  useEffect(() => {
    let active = true
    const missing = uniqueIps.filter((ip) => !geo[ip] && !isPrivateIp(ip))
    if (missing.length === 0) return
    Promise.all(
      missing.map((ip) =>
        api
          .ipInfo(ip)
          .then((info) => [ip, { country: info.country, countryCode: info.countryCode, isp: info.isp }] as const)
          .catch(() => [ip, { country: null, countryCode: null, isp: null }] as const),
      ),
    ).then((entries) => {
      if (!active) return
      setGeo((current) => ({ ...current, ...Object.fromEntries(entries) }))
    })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uniqueIps])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Only address changes are listed — one row per new public IP.
        </p>
        <TimeRangeBar value={preset} onChange={setPreset} />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <DataTable
        rows={changes}
        rowKey={(row) => row.id}
        empty="No public IP changes in this period."
        columns={[
          {
            id: 'ip',
            header: 'IP',
            cell: (row) => <span className="font-mono text-xs">{row.ip}</span>,
          },
          {
            id: 'country',
            header: 'Country',
            cell: (row) => {
              if (isPrivateIp(row.ip)) return 'Local network'
              const info = geo[row.ip]
              if (!info) return <span className="text-muted-foreground">…</span>
              return info.country || '—'
            },
          },
          {
            id: 'isp',
            header: 'ISP',
            cell: (row) => {
              if (isPrivateIp(row.ip)) return '—'
              const info = geo[row.ip]
              if (!info) return <span className="text-muted-foreground">…</span>
              return info.isp || '—'
            },
          },
          { id: 'detected', header: 'Detected at', cell: (row) => formatTimestamp(row.detectedAt) },
        ]}
      />
    </div>
  )
}
