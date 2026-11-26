import { useEffect, useMemo, useState } from 'react'
import { DataTable } from '@/components/data-table'
import { TimeRangeBar } from '@/components/time-range-bar'
import { api } from '@/lib/api'
import { formatTimestamp, rangeForPreset, type TimeRangePreset } from '@/lib/time-ranges'
import { readText } from '@/lib/telemetry-data'

type Row = Awaited<ReturnType<typeof api.telemetry>>[number]
type Device = Awaited<ReturnType<typeof api.devices>>[number]

export function IpsTelemetryPage() {
  const [preset, setPreset] = useState<TimeRangePreset>('today')
  const [deviceId, setDeviceId] = useState('')
  const [devices, setDevices] = useState<Device[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const range = useMemo(() => rangeForPreset(preset), [preset])

  useEffect(() => {
    api.devices().then(setDevices).catch(() => {})
  }, [])

  useEffect(() => {
    setError(null)
    api
      .telemetry({
        kind: 'public_ip',
        deviceId: deviceId || undefined,
        ...range,
        limit: 5000,
      })
      .then((samples) => {
        setRows(
          [...samples]
            .filter((row) => row.kind === 'public_ip')
            .sort((first, second) => Date.parse(second.recordedAt) - Date.parse(first.recordedAt)),
        )
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'))
  }, [deviceId, range])

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <h2 className="text-lg font-medium">IPs</h2>
          <TimeRangeBar value={preset} onChange={setPreset} />
        </div>
        <select
          aria-label="Device"
          className="min-h-11 max-w-xs rounded-md border border-input bg-card px-3 text-sm"
          value={deviceId}
          onChange={(e) => setDeviceId(e.target.value)}
        >
          <option value="">All devices</option>
          {devices.map((device) => (
            <option key={device.id} value={String(device.id)}>
              {device.label}
            </option>
          ))}
        </select>
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty="No IP samples in this period."
        columns={[
          {
            id: 'ip',
            header: 'IP',
            cell: (row) => (
              <span className="font-mono text-xs">
                {readText(row.payload, 'ip', 'publicIp') ?? '—'}
              </span>
            ),
          },
          { id: 'detected', header: 'Detected at', cell: (row) => formatTimestamp(row.recordedAt) },
        ]}
      />
    </div>
  )
}
