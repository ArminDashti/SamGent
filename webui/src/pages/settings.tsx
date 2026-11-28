import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DataTable } from '@/components/data-table'
import { Input } from '@/components/ui/input'
import {
  INTERVAL_FIELDS,
  api,
  type DeviceIntervals,
  type ProviderSettings,
  type ProviderSettingsUpdate,
  type ProviderTestResult,
} from '@/lib/api'
import { formatTimestamp } from '@/lib/time-ranges'
import { writeLocalDefaultDevice } from '@/lib/use-default-device'

const DEFAULT_PROVIDER_URL = 'https://opencode.ai/zen/go/v1'

type Device = Awaited<ReturnType<typeof api.devices>>[number]

type IssuedKey = {
  label: string
  apiKey: string
}

export function SettingsPage() {
  const [devices, setDevices] = useState<Device[]>([])
  const [defaultDeviceId, setDefaultDeviceId] = useState('')
  const [settingsSaved, setSettingsSaved] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [label, setLabel] = useState('')
  const [issued, setIssued] = useState<IssuedKey | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const [editId, setEditId] = useState<number | null>(null)
  const [intervals, setIntervals] = useState<DeviceIntervals | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null)

  const [provider, setProvider] = useState<ProviderSettings | null>(null)
  const [providerLoading, setProviderLoading] = useState(true)
  const [providerSaving, setProviderSaving] = useState(false)
  const [providerTesting, setProviderTesting] = useState(false)
  const [baseUrl, setBaseUrl] = useState(DEFAULT_PROVIDER_URL)
  const [model, setModel] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [providerError, setProviderError] = useState<string | null>(null)
  const [providerNotice, setProviderNotice] = useState<string | null>(null)
  const [providerTest, setProviderTest] = useState<ProviderTestResult | null>(null)

  const reload = useCallback(async () => {
    const list = await api.devices()
    setDevices(list)
    return list
  }, [])

  useEffect(() => {
    Promise.all([api.devices(), api.getSettings()])
      .then(([list, settings]) => {
        setDevices(list)
        const next = settings.defaultDeviceId ? String(settings.defaultDeviceId) : ''
        setDefaultDeviceId(next)
        writeLocalDefaultDevice(next)
      })
      .catch((err) => setLoadError(err instanceof Error ? err.message : 'load_failed'))

    api
      .getProvider()
      .then((current) => {
        setProvider(current)
        setBaseUrl(current.baseUrl || DEFAULT_PROVIDER_URL)
        setModel(current.model)
        setEnabled(current.enabled)
        setProviderError(null)
      })
      .catch((err) => setProviderError(err instanceof Error ? err.message : 'provider_load_failed'))
      .finally(() => setProviderLoading(false))
  }, [])

  async function saveDefaultDevice(next: string) {
    setDefaultDeviceId(next)
    setSettingsSaved(false)
    setActionError(null)
    try {
      const saved = await api.putSettings({
        defaultDeviceId: next ? Number(next) : null,
      })
      const resolved = saved.defaultDeviceId ? String(saved.defaultDeviceId) : ''
      setDefaultDeviceId(resolved)
      writeLocalDefaultDevice(resolved)
      setSettingsSaved(true)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'settings_save_failed')
    }
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault()
    const trimmed = label.trim()
    if (!trimmed) return
    setBusy(true)
    setActionError(null)
    try {
      const res = await api.createDevice(trimmed)
      setIssued({ label: res.label, apiKey: res.apiKey })
      setLabel('')
      await reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'create_failed')
    } finally {
      setBusy(false)
    }
  }

  async function onRotate(id: number) {
    setBusy(true)
    setActionError(null)
    try {
      const res = await api.rotateDevice(id)
      setIssued({ label: res.label, apiKey: res.apiKey })
      await reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'rotate_failed')
    } finally {
      setBusy(false)
    }
  }

  async function onDelete(id: number) {
    setBusy(true)
    setActionError(null)
    try {
      await api.deleteDevice(id)
      if (editId === id) {
        setEditId(null)
        setIntervals(null)
      }
      const list = await reload()
      if (defaultDeviceId === String(id)) {
        await saveDefaultDevice(list.length > 0 ? String(list[0].id) : '')
      }
      setConfirmDeleteId(null)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'delete_failed')
    } finally {
      setBusy(false)
    }
  }

  async function openIntervals(id: number) {
    setBusy(true)
    setActionError(null)
    try {
      const cfg = await api.getIntervals(id)
      setEditId(id)
      setIntervals(cfg)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'intervals_failed')
    } finally {
      setBusy(false)
    }
  }

  async function saveIntervals(e: FormEvent) {
    e.preventDefault()
    if (editId == null || !intervals) return
    setBusy(true)
    setActionError(null)
    try {
      const body: Record<string, number | string> = { updatedAt: intervals.updatedAt }
      for (const field of INTERVAL_FIELDS) {
        body[field.key] = intervals[field.key]
      }
      const saved = await api.putIntervals(editId, body)
      setIntervals(saved)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'save_intervals_failed')
    } finally {
      setBusy(false)
    }
  }

  async function saveProvider(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setProviderSaving(true)
    setProviderError(null)
    setProviderNotice(null)
    setProviderTest(null)

    const body: ProviderSettingsUpdate = { baseUrl: baseUrl.trim(), model: model.trim(), enabled }
    const key = apiKey.trim()
    if (key) body.apiKey = key

    try {
      const saved = await api.putProvider(body)
      setProvider(saved)
      setBaseUrl(saved.baseUrl)
      setModel(saved.model)
      setEnabled(saved.enabled)
      setApiKey('')
      setProviderNotice('Saved.')
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : 'provider_save_failed')
    } finally {
      setProviderSaving(false)
    }
  }

  async function testProvider() {
    setProviderTesting(true)
    setProviderError(null)
    setProviderNotice(null)
    setProviderTest(null)
    try {
      setProviderTest(await api.postProviderTest())
    } catch (err) {
      setProviderError(err instanceof Error ? err.message : 'provider_test_failed')
    } finally {
      setProviderTesting(false)
    }
  }

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      {loadError ? <p className="text-sm text-destructive xl:col-span-2">{loadError}</p> : null}
      {actionError ? <p className="text-sm text-destructive xl:col-span-2">{actionError}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Default device</CardTitle>
          <p className="text-sm text-muted-foreground">
            Every page opens on this phone. No per-page picker.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <select
            aria-label="Default device"
            className="min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm"
            value={defaultDeviceId}
            onChange={(e) => saveDefaultDevice(e.target.value)}
            disabled={busy}
          >
            <option value="">All devices</option>
            {devices.map((device) => (
              <option key={device.id} value={String(device.id)}>
                {device.label}
              </option>
            ))}
          </select>
          {settingsSaved ? <p className="text-xs text-emerald-400">Saved.</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Add device</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form className="flex flex-wrap items-center gap-2" onSubmit={onCreate}>
            <Input
              aria-label="Phone label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Phone label"
              disabled={busy}
              className="min-w-[12rem] flex-1"
            />
            <Button type="submit" disabled={busy || !label.trim()}>
              Create
            </Button>
          </form>
          {issued ? (
            <div className="space-y-2 rounded-md border border-border bg-muted/40 p-3">
              <p className="text-xs text-muted-foreground">
                {issued.label} — copy this key into the app now, it is shown once.
              </p>
              <p className="break-all font-mono text-xs">{issued.apiKey}</p>
              <div className="flex gap-2">
                <Button
                  type="button"
                  className="min-h-8 px-2 text-xs"
                  onClick={() => navigator.clipboard.writeText(issued.apiKey)}
                >
                  Copy key
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-8 px-2 text-xs"
                  onClick={() => setIssued(null)}
                >
                  Dismiss
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Devices</CardTitle>
        </CardHeader>
        <CardContent>
          <DataTable
            rows={devices}
            rowKey={(device) => device.id}
            empty="No devices yet."
            columns={[
              { id: 'label', header: 'Phone', cell: (device) => device.label },
              { id: 'os', header: 'OS', cell: (device) => device.osVersion ?? '—' },
              { id: 'last', header: 'Last update', cell: (device) => formatTimestamp(device.lastSeenAt) },
              {
                id: 'actions',
                header: '',
                className: 'text-right',
                cell: (device) => (
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-8 px-2 text-xs"
                      disabled={busy}
                      onClick={() => openIntervals(device.id)}
                    >
                      Intervals
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-8 px-2 text-xs"
                      disabled={busy}
                      onClick={() => onRotate(device.id)}
                    >
                      Rotate key
                    </Button>
                    {confirmDeleteId === device.id ? (
                      <Button
                        type="button"
                        className="min-h-8 bg-destructive px-2 text-xs text-background"
                        disabled={busy}
                        onClick={() => onDelete(device.id)}
                      >
                        Confirm delete
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-8 px-2 text-xs text-destructive"
                        disabled={busy}
                        onClick={() => setConfirmDeleteId(device.id)}
                      >
                        Delete
                      </Button>
                    )}
                  </div>
                ),
              },
            ]}
          />

          {editId != null && intervals ? (
            <form className="mt-4 space-y-3 border-t border-border pt-4" onSubmit={saveIntervals}>
              <p className="text-sm font-medium">
                Intervals — {devices.find((device) => device.id === editId)?.label ?? editId}
              </p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {INTERVAL_FIELDS.map((field) => (
                  <div key={field.key} className="space-y-1">
                    <label className="text-xs text-muted-foreground" htmlFor={`iv-${field.key}`}>
                      {field.label}
                    </label>
                    <Input
                      id={`iv-${field.key}`}
                      type="number"
                      min={60}
                      max={86400}
                      value={intervals[field.key]}
                      disabled={busy}
                      onChange={(e) =>
                        setIntervals({ ...intervals, [field.key]: Number(e.target.value) })
                      }
                    />
                  </div>
                ))}
              </div>
              <div className="flex gap-2">
                <Button type="submit" disabled={busy}>
                  Save intervals
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setEditId(null)
                    setIntervals(null)
                  }}
                >
                  Close
                </Button>
              </div>
            </form>
          ) : null}
        </CardContent>
      </Card>

      <Card className="xl:col-span-2">
        <CardHeader>
          <CardTitle>Provider</CardTitle>
          <p className="text-sm text-muted-foreground">Connect the app to an LLM. OpenCode Go is supported.</p>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={saveProvider}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-sm text-muted-foreground" htmlFor="provider-base-url">
                  Base URL
                </label>
                <Input
                  id="provider-base-url"
                  type="url"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  disabled={providerLoading || providerSaving}
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm text-muted-foreground" htmlFor="provider-model">
                  Model
                </label>
                <Input
                  id="provider-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={provider?.kind ?? 'opencode-go'}
                  disabled={providerLoading || providerSaving}
                />
              </div>
              <div className="space-y-1 sm:col-span-2">
                <label className="text-sm text-muted-foreground" htmlFor="provider-api-key">
                  API key
                </label>
                <Input
                  id="provider-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={provider?.hasKey ? `saved ${provider.keyPreview ?? ''}` : 'API key'}
                  disabled={providerLoading || providerSaving}
                  autoComplete="new-password"
                />
              </div>
            </div>
            <label className="inline-flex min-h-10 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={providerLoading || providerSaving}
                className="size-4 accent-primary"
              />
              Enabled
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={providerLoading || providerSaving}>
                {providerSaving ? 'Saving…' : 'Save'}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={testProvider}
                disabled={providerLoading || providerSaving || providerTesting}
              >
                {providerTesting ? 'Testing…' : 'Test connection'}
              </Button>
            </div>
            {providerNotice ? (
              <p className="text-sm text-muted-foreground" role="status">
                {providerNotice}
              </p>
            ) : null}
            {providerTest ? (
              <p
                className={providerTest.ok ? 'text-sm text-emerald-400' : 'text-sm text-destructive'}
                role="status"
              >
                {providerTest.ok
                  ? `OK — ${providerTest.reply ?? (providerTest.status ? `HTTP ${providerTest.status}` : 'Connected')}`
                  : providerTest.error ??
                    (providerTest.status ? `HTTP ${providerTest.status}` : 'Connection failed')}
              </p>
            ) : null}
            {providerError ? (
              <p className="text-sm text-destructive" role="alert">
                {providerError}
              </p>
            ) : null}
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
