import { Outlet } from 'react-router-dom'
import { PageHeader } from '@/components/page-header'

export function TelemetryLayout() {
  return (
    <div>
      <PageHeader
        title="Telemetry"
        description="GPS locations, network and battery readings, and public IP history from enrolled phones."
      />
      <Outlet />
    </div>
  )
}
