import { useEffect, useState } from 'react'
import { api } from '@/lib/api'

export type DefaultDevice = {
  deviceId: string
  loading: boolean
}

const DEVICE_KEY = 'samgent_default_device'

export function readLocalDefaultDevice(): string {
  return localStorage.getItem(DEVICE_KEY) ?? ''
}

export function writeLocalDefaultDevice(value: string) {
  if (value) localStorage.setItem(DEVICE_KEY, value)
  else localStorage.removeItem(DEVICE_KEY)
}

export function useDefaultDevice(): DefaultDevice {
  const [deviceId, setDeviceId] = useState(readLocalDefaultDevice)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api
      .getSettings()
      .then((settings) => {
        if (!active) return
        const next = settings.defaultDeviceId ? String(settings.defaultDeviceId) : ''
        setDeviceId(next)
        writeLocalDefaultDevice(next)
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  return { deviceId, loading }
}
