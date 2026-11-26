import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { DataTable } from '@/components/data-table'
import { PageHeader } from '@/components/page-header'
import { TimeRangeBar } from '@/components/time-range-bar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { formatTimestamp, rangeForPreset, type TimeRangePreset } from '@/lib/time-ranges'

type Row = Awaited<ReturnType<typeof api.sms>>[number]
type Device = Awaited<ReturnType<typeof api.devices>>[number]

const FLAG_STYLES = {
  otp: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  money: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  link: 'border-sky-500/30 bg-sky-500/10 text-sky-400',
  plain: 'border-border bg-muted text-muted-foreground',
} as const

const FLAG_LABELS: Record<string, string> = {
  otp: 'OTP',
  money: 'Money',
  link: 'Link',
  plain: 'Plain',
}

export function SmsPage() {
  const [preset, setPreset] = useState<TimeRangePreset>('this_month')
  const [deviceId, setDeviceId] = useState('')
  const [devices, setDevices] = useState<Device[]>([])
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)

  const range = useMemo(() => rangeForPreset(preset), [preset])

  useEffect(() => {
    api.devices().then(setDevices).catch(() => {})
  }, [])

  useEffect(() => {
    setError(null)
    api
      .sms({ ...range, deviceId: deviceId || undefined, q: filter || undefined, limit: 5000 })
      .then((messages) => {
        setRows(
          [...messages].sort(
            (first, second) => Date.parse(second.receivedAt) - Date.parse(first.receivedAt),
          ),
        )
      })
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'))
  }, [deviceId, filter, range])

  function onSearch(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setFilter(q.trim())
  }

  return (
    <div>
      <PageHeader
        title="SMS"
        description="Messages received by enrolled phones."
        actions={<TimeRangeBar value={preset} onChange={setPreset} />}
      />
      <div className="mb-4 flex flex-col gap-2 sm:flex-row">
        <form onSubmit={onSearch} className="flex min-w-0 flex-1 gap-2">
          <Input
            aria-label="Search messages"
            placeholder="Search SMS"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Button type="submit">Search</Button>
        </form>
        <select
          aria-label="Device"
          className="min-h-11 rounded-md border border-input bg-card px-3 text-sm sm:min-w-48"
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
      {error ? <p className="mb-4 text-sm text-destructive">{error}</p> : null}
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty="No SMS in this period."
        columns={[
          { id: 'name', header: 'Name', cell: (row) => row.name || '—' },
          {
            id: 'number',
            header: 'Number',
            cell: (row) => <span className="font-mono text-xs">{row.address}</span>,
          },
          {
            id: 'text',
            header: 'Text',
            className: 'max-w-xl whitespace-normal break-words',
            cell: (row) => <span className="block max-w-xl whitespace-normal break-words">{row.body}</span>,
          },
          {
            id: 'flag',
            header: 'Flag',
            cell: (row) => (
              <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${FLAG_STYLES[row.flag]}`}>
                {FLAG_LABELS[row.flag] ?? row.flag}
              </span>
            ),
          },
          { id: 'received', header: 'Received at', cell: (row) => formatTimestamp(row.receivedAt) },
        ]}
      />
    </div>
  )
}
