import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { DataTable } from '@/components/data-table'
import { TextModal } from '@/components/text-modal'
import { TimeRangeBar } from '@/components/time-range-bar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { api } from '@/lib/api'
import { formatTimestamp, rangeForPreset, type TimeRangePreset } from '@/lib/time-ranges'
import { useDefaultDevice } from '@/lib/use-default-device'

type Row = Awaited<ReturnType<typeof api.sms>>[number]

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
  const { deviceId } = useDefaultDevice()
  const [preset, setPreset] = useState<TimeRangePreset>('this_month')
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('')
  const [rows, setRows] = useState<Row[]>([])
  const [open, setOpen] = useState<Row | null>(null)
  const [error, setError] = useState<string | null>(null)

  const range = useMemo(() => rangeForPreset(preset), [preset])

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
    <div className="space-y-3">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <form onSubmit={onSearch} className="flex min-w-0 flex-1 gap-2">
          <Input
            aria-label="Search messages"
            placeholder="Search SMS"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <Button type="submit">Search</Button>
        </form>
        <TimeRangeBar value={preset} onChange={setPreset} />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <DataTable
        rows={rows}
        rowKey={(row) => row.id}
        empty="No SMS in this period."
        className="[&_table]:min-w-full [&_table]:table-fixed"
        columns={[
          { id: 'name', header: 'Name', className: 'w-36', cell: (row) => row.name || '—' },
          {
            id: 'number',
            header: 'Number',
            className: 'w-40',
            cell: (row) => <span className="font-mono text-xs">{row.address}</span>,
          },
          {
            id: 'text',
            header: 'Text',
            cell: (row) => (
              <button
                type="button"
                onClick={() => setOpen(row)}
                title="Show full message"
                className="block w-full cursor-pointer truncate text-left text-sm text-foreground/90 hover:text-foreground"
              >
                {row.body.replace(/\s+/g, ' ').trim() || '(empty)'}
              </button>
            ),
          },
          {
            id: 'flag',
            header: 'Flag',
            className: 'w-24',
            cell: (row) => (
              <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs ${FLAG_STYLES[row.flag]}`}>
                {FLAG_LABELS[row.flag] ?? row.flag}
              </span>
            ),
          },
          {
            id: 'received',
            header: 'Received at',
            className: 'w-48',
            cell: (row) => <span className="whitespace-nowrap">{formatTimestamp(row.receivedAt)}</span>,
          },
        ]}
      />
      {open ? (
        <TextModal
          title={open.name || open.address}
          subtitle={formatTimestamp(open.receivedAt)}
          text={open.body}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </div>
  )
}
