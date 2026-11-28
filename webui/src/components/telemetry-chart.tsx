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
  unit?: string
  emptyMessage?: string
  minValue?: number
  maxValue?: number
  filled?: boolean
}

const WIDTH = 1200
const HEIGHT = 340
const MARGIN = { top: 18, right: 32, bottom: 46, left: 96 }
const Y_TICKS = 5
const X_TICKS = 5

function formatTime(ms: number, spanMs: number) {
  const date = new Date(ms)
  if (spanMs <= 36 * 3600 * 1000) {
    return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function TelemetryChart({
  points,
  label,
  unit = '',
  emptyMessage = 'No samples',
  minValue,
  maxValue,
  filled = false,
}: TelemetryChartProps) {
  const chartPoints = points
    .filter((point) => Number.isFinite(point.value) && Number.isFinite(Date.parse(point.recordedAt)))
    .sort((first, second) => Date.parse(first.recordedAt) - Date.parse(second.recordedAt))

  if (chartPoints.length === 0) {
    return <p className="py-12 text-center text-sm text-muted-foreground">{emptyMessage}</p>
  }

  const plotWidth = WIDTH - MARGIN.left - MARGIN.right
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom
  const times = chartPoints.map((point) => Date.parse(point.recordedAt))
  const firstTime = Math.min(...times)
  const lastTime = Math.max(...times)
  const span = lastTime - firstTime || 1

  const dataMin = Math.min(...chartPoints.map((point) => point.value))
  const dataMax = Math.max(...chartPoints.map((point) => point.value))
  const dataRange = dataMax - dataMin
  const pad = dataRange === 0 ? Math.max(Math.abs(dataMax) * 0.05, 1) : dataRange * 0.12
  const yMin = minValue ?? dataMin - pad
  const yMax = maxValue ?? dataMax + pad
  const yRange = yMax - yMin || 1

  const xFor = (time: number) => MARGIN.left + ((time - firstTime) / span) * plotWidth
  const yFor = (value: number) => MARGIN.top + ((yMax - value) / yRange) * plotHeight

  const series = new Map<string, TelemetryChartPoint[]>()
  for (const point of chartPoints) {
    const key = point.series ?? 'default'
    const bucket = series.get(key)
    if (bucket) bucket.push(point)
    else series.set(key, [point])
  }

  const yTickValues = Array.from({ length: Y_TICKS }, (_, index) => yMin + (yRange * index) / (Y_TICKS - 1))
  const xTickTimes = Array.from({ length: X_TICKS }, (_, index) => firstTime + (span * index) / (X_TICKS - 1))
  const unitSuffix = unit ? ` ${unit}` : ''

  return (
    <div className="w-full">
      <svg
        className="block h-auto w-full"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${label} chart`}
      >
        {yTickValues.map((value, index) => {
          const y = yFor(value)
          return (
            <g key={`y-${index}`}>
              <line
                x1={MARGIN.left}
                x2={WIDTH - MARGIN.right}
                y1={y}
                y2={y}
                className="stroke-border"
                strokeWidth="1"
                strokeDasharray={index === 0 ? undefined : '4 6'}
              />
              <text
                x={MARGIN.left - 12}
                y={y + 5}
                textAnchor="end"
                className="fill-muted-foreground"
                fontSize="16"
              >
                {`${Math.round(value)}${unitSuffix}`}
              </text>
            </g>
          )
        })}

        {xTickTimes.map((time, index) => {
          const x = xFor(time)
          return (
            <g key={`x-${index}`}>
              <line
                x1={x}
                x2={x}
                y1={MARGIN.top}
                y2={HEIGHT - MARGIN.bottom}
                className="stroke-border"
                strokeWidth="1"
                strokeDasharray="2 8"
                opacity="0.5"
              />
              <text
                x={x}
                y={HEIGHT - 16}
                textAnchor={index === 0 ? 'start' : index === X_TICKS - 1 ? 'end' : 'middle'}
                className="fill-muted-foreground"
                fontSize="15"
              >
                {formatTime(time, span)}
              </text>
            </g>
          )
        })}

        {Array.from(series.entries(), ([name, pointsInSeries]) => {
          const first = pointsInSeries[0]
          const last = pointsInSeries[pointsInSeries.length - 1]
          const path = pointsInSeries
            .map(
              (point, index) =>
                `${index === 0 ? 'M' : 'L'} ${xFor(Date.parse(point.recordedAt))} ${yFor(point.value)}`,
            )
            .join(' ')
          const areaPath = `${path} L ${xFor(Date.parse(last.recordedAt))} ${yFor(yMin)} L ${xFor(Date.parse(first.recordedAt))} ${yFor(yMin)} Z`
          const color = first.color

          return (
            <g key={name}>
              {filled ? <path d={areaPath} fill={color} fillOpacity="0.16" /> : null}
              {pointsInSeries.length > 1 ? (
                <path
                  d={path}
                  fill="none"
                  stroke={color}
                  strokeWidth="2.5"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : null}
            </g>
          )
        })}

        {chartPoints.map((point) => (
          <circle
            key={point.id}
            cx={xFor(Date.parse(point.recordedAt))}
            cy={yFor(point.value)}
            r={chartPoints.length > 60 ? 3 : 4.5}
            fill={point.color}
            stroke="var(--color-card)"
            strokeWidth="1.5"
          >
            <title>{`${point.value}${unitSuffix} · ${new Date(point.recordedAt).toLocaleString()}`}</title>
          </circle>
        ))}
      </svg>
    </div>
  )
}
