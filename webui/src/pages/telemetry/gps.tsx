import { useEffect, useMemo, useState } from 'react'
import { divIcon, latLng, latLngBounds } from 'leaflet'
import { MapContainer, Marker, Polyline, Popup, TileLayer, useMap } from 'react-leaflet'
import { TimeRangeBar } from '@/components/time-range-bar'
import { api } from '@/lib/api'
import { formatTimestamp, rangeForPreset, type TimeRangePreset } from '@/lib/time-ranges'
import { getGpsCoordinates, readNumber } from '@/lib/telemetry-data'
import { useDefaultDevice } from '@/lib/use-default-device'

type Row = Awaited<ReturnType<typeof api.telemetry>>[number]
type GpsPoint = {
  id: number
  recordedAt: string
  latitude: number
  longitude: number
  accuracy: number | null
}

const DEFAULT_CENTER: [number, number] = [35.7, 51.4]
const standardIcon = divIcon({
  className: 'gps-marker',
  html: '<span></span>',
  iconSize: [16, 16],
  iconAnchor: [8, 8],
})
const newestIcon = divIcon({
  className: 'gps-marker gps-marker-newest',
  html: '<span></span>',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
})

function FitMapToPoints({ points }: { points: GpsPoint[] }) {
  const map = useMap()

  useEffect(() => {
    if (points.length === 0) {
      map.setView(DEFAULT_CENTER, 10)
      return
    }
    map.fitBounds(
      latLngBounds(points.map((point) => latLng(point.latitude, point.longitude))),
      { padding: [24, 24], maxZoom: 16 },
    )
  }, [map, points])

  return null
}

function toGpsPoints(rows: Row[]): GpsPoint[] {
  return rows
    .filter((row) => row.kind === 'gps')
    .flatMap((row) => {
      const coordinates = getGpsCoordinates(row.payload)
      if (!coordinates) return []
      return [
        {
          id: row.id,
          recordedAt: row.recordedAt,
          ...coordinates,
          accuracy: readNumber(row.payload, 'accuracy', 'accuracyM'),
        },
      ]
    })
    .sort((first, second) => Date.parse(first.recordedAt) - Date.parse(second.recordedAt))
}

export function GpsTelemetryPage() {
  const { deviceId } = useDefaultDevice()
  const [preset, setPreset] = useState<TimeRangePreset>('today')
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const range = useMemo(() => rangeForPreset(preset), [preset])
  const points = useMemo(() => toGpsPoints(rows), [rows])

  useEffect(() => {
    setError(null)
    api
      .telemetry({
        kind: 'gps',
        deviceId: deviceId || undefined,
        ...range,
        limit: 5000,
      })
      .then(setRows)
      .catch((e) => setError(e instanceof Error ? e.message : 'failed'))
  }, [deviceId, range])

  const track = points.map((point) => [point.latitude, point.longitude] as [number, number])

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          {points.length > 0
            ? `${points.length} points · ${formatTimestamp(points[0].recordedAt)} → ${formatTimestamp(points[points.length - 1].recordedAt)}`
            : 'No location history in this period.'}
        </p>
        <TimeRangeBar value={preset} onChange={setPreset} />
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className="relative h-[calc(100vh-15rem)] min-h-[28rem] overflow-hidden rounded-lg border border-border bg-card">
        <MapContainer center={DEFAULT_CENTER} zoom={10} maxZoom={19} className="h-full w-full">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
          <FitMapToPoints points={points} />
          {track.length > 1 ? (
            <Polyline positions={track} pathOptions={{ color: '#3794ff', weight: 3, opacity: 0.75 }} />
          ) : null}
          {points.map((point, index) => (
            <Marker
              key={point.id}
              position={[point.latitude, point.longitude]}
              icon={index === points.length - 1 ? newestIcon : standardIcon}
            >
              <Popup>
                <div className="space-y-1 text-sm">
                  <p className="font-medium">{index === points.length - 1 ? 'Latest' : `Point ${index + 1}`}</p>
                  <p>{formatTimestamp(point.recordedAt)}</p>
                  <p>
                    {point.latitude.toFixed(5)}, {point.longitude.toFixed(5)}
                  </p>
                  <p>Accuracy: {point.accuracy == null ? '—' : `${Math.round(point.accuracy)} m`}</p>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
      </div>
    </div>
  )
}
