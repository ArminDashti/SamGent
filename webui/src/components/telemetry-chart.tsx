export type TelemetryChartPoint = {
  id: string | number
  recordedAt: string
  value: number
  color: string
  series?: string
}

type TelemetryChartProps = {
  points: TelemetryChartPoint[]
  label: string
  emptyMessage?: string
  minValue?: number
  maxValue?: number
  filled?: boolean
}

const WIDTH = 720
const HEIGHT = 248
const MARGIN = { top: 14, right: 18, bottom: 34, left: 56 }

export function TelemetryChart({
  points,
  label,
  emptyMessage = 'No samples',
  minValue,
  maxValue,
  filled = false,
}: TelemetryChartProps) {
  const chartPoints = points
    .filter((point) => Number.isFinite(point.value) && Number.isFinite(Date.parse(point.recordedAt)))
    .sort((first, second) => Date.parse(first.recordedAt) - Date.parse(second.recordedAt))

  if (chartPoints.length === 0) {
    return <p className="py-10 text-center text-sm text-muted-foreground">{emptyMessage}</p>
  }

  const plotWidth = WIDTH - MARGIN.left - MARGIN.right
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
  const times = chartPoints.map((point) => Date.parse(point.recordedAt))
  const firstTime = Math.min(...times)
  const lastTime = Math.max(...times)
  const dataMin = Math.min(...chartPoints.map((point) => point.value))
  const dataMax = Math.max(...chartPoints.map((point) => point.value))
  const valueRange = dataMax - dataMin
  const yMin = minValue ?? dataMin - (valueRange === 0 ? 1 : valueRange * 0.1)
  const yMax = maxValue ?? dataMax + (valueRange === 0 ? 1 : valueRange * 0.1)
  const yRange = yMax - yMin || 1
  const xFor = (time: number) => MARGIN.left + (lastTime === firstTime ? 0.5 : (time - firstTime) / (lastTime - firstTime)) * plotWidth
  const yFor = (value: number) => MARGIN.top + ((yMax - value) / yRange) * plotHeight
  const series = new Map<string, TelemetryChartPoint[]>()

  for (const point of chartPoints) {
    const key = point.series ?? 'default'
    const pointsInSeries = series.get(key)
    if (pointsInSeries) pointsInSeries.push(point)
    else series.set(key, [point])
  }

  return (
    <svg className="block w-full" viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
      {Array.from({ length: 5 }, (_, index) => {
        const value = yMin + (yRange * index) / 4
        const y = yFor(value)
        return (
          <g key={index}>
            <line
              x1={MARGIN.left}
              x2={WIDTH - MARGIN.right}
              y1={y}
              y2={y}
              className="stroke-border"
              strokeWidth="1"
            />
            <text x={MARGIN.left - 8} y={y + 4} textAnchor="end" className="fill-muted-foreground text-[11px]">
              {Math.round(value)}
            </text>
          </g>
        )
      })}
      {Array.from(series.entries(), ([name, pointsInSeries]) => {
        const first = pointsInSeries[0]
        const last = pointsInSeries[pointsInSeries.length - 1]
        const path = pointsInSeries
          .map((point, index) => `${index === 0 ? 'M' : 'L'} ${xFor(Date.parse(point.recordedAt))} ${yFor(point.value)}`)
          .join(' ')
        const areaPath = `${path} L ${xFor(Date.parse(last.recordedAt))} ${yFor(yMin)} L ${xFor(Date.parse(first.recordedAt))} ${yFor(yMin)} Z`
        const color = first.color

        return (
          <g key={name}>
            {filled ? <path d={areaPath} fill={color} fillOpacity="0.14" /> : null}
            <path d={path} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          </g>
        )
      })}
      {chartPoints.map((point) => (
        <circle
          key={point.id}
          cx={xFor(Date.parse(point.recordedAt))}
          cy={yFor(point.value)}
          r="4"
          fill={point.color}
          stroke="var(--color-card)"
          strokeWidth="1.5"
        >
          <title>{`${point.value} · ${new Date(point.recordedAt).toLocaleString()}`}</title>
        </circle>
      ))}
      <text x={MARGIN.left} y={HEIGHT - 8} className="fill-muted-foreground text-[11px]">
        {new Date(firstTime).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </text>
      <text x={WIDTH - MARGIN.right} y={HEIGHT - 8} textAnchor="end" className="fill-muted-foreground text-[11px]">
        {new Date(lastTime).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}
      </text>
    </svg>
  )
}
