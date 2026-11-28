import { useEffect, useMemo, useState } from 'react'
import { TelemetryChart, type TelemetryChartPoint } from '@/components/telemetry-chart'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { api } from '@/lib/api'
import { getSignalColor, getSimSlot, getSsidColor, readNumber, readText } from '@/lib/telemetry-data'
import { useDefaultDevice } from '@/lib/use-default-device'

type Row = Awaited<ReturnType<typeof api.telemetry>>[number]

const SIGNAL_LEGEND = [
  { label: '5G', color: '#8b5cf6' },
  { label: '4G/LTE/LTE+', color: '#3b82f6' },
  { label: '3G/HSPA/UMTS', color: '#14b8a6' },
  { label: '2G/GPRS/EDGE', color: '#f59e0b' },
] as const

const BATTERY_COLOR = '#3794ff'

function windowFromYesterday(now: Date) {
  const from = new Date(now)
  from.setHours(0, 0, 0, 0)
  from.setDate(from.getDate() - 1)
  return { from: from.toISOString(), to: now.toISOString() }
}

function latestValue(points: TelemetryChartPoint[], unit: string) {
  const latest = points.reduce<TelemetryChartPoint | null>((current, point) => {
    if (!current || Date.parse(point.recordedAt) > Date.parse(current.recordedAt)) return point
    return current
  }, null)
  return latest ? `${latest.value} ${unit}` : '—'
}

function signalPoints(rows: Row[], networkTypes: Row[], simSlot: 0 | 1): TelemetryChartPoint[] {
  return rows.flatMap((row) => {
    if (row.kind !== 'network_signal' || getSimSlot(row.payload) !== simSlot) return []
    const value = readNumber(row.payload, 'dbm', 'signalDbm', 'signalStrengthDbm')
    if (value == null) return []
    return [{ id: row.id, recordedAt: row.recordedAt, value, color: getSignalColor(row, networkTypes) }]
  })
}

function batteryPoints(rows: Row[]): TelemetryChartPoint[] {
  return rows.flatMap((row) => {
    if (row.kind !== 'battery') return []
    const value = readNumber(row.payload, 'levelPct')
    if (value == null) return []
    return [{ id: row.id, recordedAt: row.recordedAt, value, color: BATTERY_COLOR, series: 'battery' }]
  })
}

function wifiPoints(rows: Row[]): TelemetryChartPoint[] {
  return rows.flatMap((row) => {
    if (row.kind !== 'wifi') return []
    const value = readNumber(row.payload, 'rssi')
    if (value == null) return []
    const ssid = readText(row.payload, 'ssid', 'wifiSsid') ?? 'Unknown SSID'
    return [{ id: row.id, recordedAt: row.recordedAt, value, color: getSsidColor(ssid), series: ssid }]
  })
}

function ChartCard({
  title,
  latest,
  points,
  unit,
  emptyMessage,
  minValue,
  maxValue,
  filled,
  legend,
}: {
  title: string
  latest: string
  points: TelemetryChartPoint[]
  unit: string
  emptyMessage?: string
  minValue?: number
  maxValue?: number
  filled?: boolean
  legend?: Array<{ label: string; color: string }>
}) {
  return (
    <Card className="w-full">
      <CardHeader className="flex-row items-start justify-between gap-3">
        <CardTitle>{title}</CardTitle>
        <span className="shrink-0 font-mono text-sm text-muted-foreground">{latest}</span>
      </CardHeader>
      <CardContent>
        <TelemetryChart
          points={points}
          label={title}
          unit={unit}
          emptyMessage={emptyMessage}
          minValue={minValue}
          maxValue={maxValue}
          filled={filled}
        />
        {legend?.length ? (
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground">
            {legend.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span className="size-2 rounded-full" style={{ backgroundColor: item.color }} aria-hidden />
                {item.label}
              </span>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function DataTelemetryPage() {
  const { deviceId } = useDefaultDevice()
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const range = useMemo(() => windowFromYesterday(new Date()), [])

  useEffect(() => {
    setError(null)
    api
      .telemetry({
        kinds: ['network_signal', 'network_type', 'battery', 'wifi'],
        deviceId: deviceId || undefined,
        ...range,
        limit: 5000,
      })
      .then(setRows)
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'))
  }, [deviceId, range])

  const networkTypes = useMemo(() => rows.filter((row) => row.kind === 'network_type'), [rows])
  const simOne = useMemo(() => signalPoints(rows, networkTypes, 0), [rows, networkTypes])
  const simTwo = useMemo(() => signalPoints(rows, networkTypes, 1), [rows, networkTypes])
  const battery = useMemo(() => batteryPoints(rows), [rows])
  const wifi = useMemo(() => wifiPoints(rows), [rows])
  const wifiLegend = useMemo(
    () =>
      [...new Map(wifi.map((point) => [point.series ?? 'Unknown SSID', point.color] as const)).entries()].map(
        ([label, color]) => ({ label, color }),
      ),
    [wifi],
  )

  return (
    <div className="space-y-4">
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <ChartCard
        title="Network Signal Sim 1"
        latest={latestValue(simOne, 'dBm')}
        points={simOne}
        unit="dBm"
        legend={[...SIGNAL_LEGEND]}
      />
      <ChartCard
        title="Network Signal Sim 2"
        latest={latestValue(simTwo, 'dBm')}
        points={simTwo}
        unit="dBm"
        emptyMessage="No Sim 2 samples"
        legend={[...SIGNAL_LEGEND]}
      />
      <ChartCard
        title="Battery"
        latest={latestValue(battery, '%')}
        points={battery}
        unit="%"
        minValue={0}
        maxValue={100}
        filled
      />
      <ChartCard
        title="Wi-Fi"
        latest={latestValue(wifi, 'dBm')}
        points={wifi}
        unit="dBm"
        legend={wifiLegend}
      />
    </div>
  )
}
