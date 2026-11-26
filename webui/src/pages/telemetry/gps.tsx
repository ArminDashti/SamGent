import { useEffect, useMemo, useState } from 'react'
import { divIcon, latLng, latLngBounds } from 'leaflet'
import { MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet'
import { PageHeader } from '@/components/page-header'
import { TimeRangeBar } from '@/components/time-range-bar'
import { api } from '@/lib/api'
import { formatTimestamp, rangeForPreset, type TimeRangePreset } from '@/lib/time-ranges'
import { getGpsCoordinates, readNumber } from '@/lib/telemetry-data'

type Row = Awaited<ReturnType<typeof api.telemetry>>[number]
type Device = Awaited<ReturnType<typeof api.devices>>[number]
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
  iconSize: [18, 18],
  iconAnchor: [9, 9],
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
          accuracy: readNumber(row.payload, 'accuracy'),
        },
      ]
    })
    .sort((first, second) => Date.parse(first.recordedAt) - Date.parse(second.recordedAt))
}

export function GpsTelemetryPage() {
  const [preset, setPreset] = useState<TimeRangePreset>('today')
  const [deviceId, setDeviceId] = useState('')
  const [devices, setDevices] = useState<Device[]>([])
  const [rows, setRows] = useState<Row[]>([])
  const [error, setError] = useState<string | null>(null)
  const range = useMemo(() => rangeForPreset(preset), [preset])
  const points = useMemo(() => toGpsPoints(rows), [rows])

  useEffect(() => {
    api.devices().then(setDevices).catch(() => {})
  }, [])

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

  return (
    <div className="space-y-4">
      <PageHeader
        title="GPS"
        description="Location samples recorded by enrolled phones."
        actions={<TimeRangeBar value={preset} onChange={setPreset} />}
      />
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
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className="relative h-[32rem] overflow-hidden rounded-lg border border-border bg-card">
        <MapContainer center={DEFAULT_CENTER} zoom={10} maxZoom={19} className="h-full w-full">
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            maxZoom={19}
          />
          <FitMapToPoints points={points} />
          {points.map((point, index) => (
            <Marker
              key={point.id}
              position={[point.latitude, point.longitude]}
              icon={index === points.length - 1 ? newestIcon : standardIcon}
            >
              <Popup>
                <div className="space-y-1 text-sm">
                  <p>{formatTimestamp(point.recordedAt)}</p>
                  <p>Accuracy: {point.accuracy == null ? '—' : `${point.accuracy} m`}</p>
                </div>
              </Popup>
            </Marker>
          ))}
        </MapContainer>
        {points.length === 0 ? (
          <div className="pointer-events-none absolute left-1/2 top-4 z-[500] -translate-x-1/2 rounded-md border border-border bg-card/95 px-4 py-2 text-sm text-muted-foreground shadow-md">
            No GPS samples in this period.
          </div>
        ) : null}
      </div>
    </div>
  )
}
