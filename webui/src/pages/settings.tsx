import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { api, type ProviderSettings, type ProviderSettingsUpdate, type ProviderTestResult } from '@/lib/api'

const DEFAULT_PROVIDER_URL = 'https://opencode.ai/zen/go/v1'

type IssuedKey = {
  label: string
  deviceUid: string
  apiKey: string
  reason: 'created' | 'rotated'
}

export function SettingsPage() {
  const [label, setLabel] = useState('')
  const [issued, setIssued] = useState<IssuedKey | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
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

  useEffect(() => {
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

  async function onCreate(e: FormEvent) {
    e.preventDefault()
    const trimmed = label.trim()
    if (!trimmed) return
    setBusy(true)
    setError(null)
    setCopied(false)
    try {
      const res = await api.createDevice(trimmed)
      setIssued({
        label: res.label,
        deviceUid: res.deviceUid,
        apiKey: res.apiKey,
        reason: 'created',
      })
      setLabel('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'create_failed')
    } finally {
      setBusy(false)
    }
  }

  async function copyKey() {
    if (!issued) return
    try {
      await navigator.clipboard.writeText(issued.apiKey)
      setCopied(true)
    } catch {
      setError('clipboard_failed')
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
      setProviderNotice('Provider settings saved.')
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
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Settings" description="Provision devices and open advanced data tools." />

      <Card>
        <CardHeader>
          <CardTitle>Create device</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="flex flex-wrap items-end gap-3" onSubmit={onCreate}>
            <div className="min-w-[16rem] flex-1 space-y-1">
              <label className="text-sm text-muted-foreground" htmlFor="device-label">
                Phone label
              </label>
              <Input
                id="device-label"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Kitchen phone"
                disabled={busy}
              />
            </div>
            <Button type="submit" disabled={busy || !label.trim()}>
              Create device
            </Button>
          </form>
          <p className="mt-3 text-sm text-muted-foreground">
            Copy the API key into the Android app with your server base URL. The key is shown once.
          </p>
          {error ? <p className="mt-2 text-sm text-destructive">{error}</p> : null}
        </CardContent>
      </Card>

      {issued ? (
        <Card>
          <CardHeader>
            <CardTitle>API key — copy now</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              {issued.label} · <span className="font-mono text-xs">{issued.deviceUid}</span>
            </p>
            <p className="break-all rounded-md border border-border bg-muted/40 p-3 font-mono text-sm">
              {issued.apiKey}
            </p>
            <Button type="button" onClick={copyKey}>
              {copied ? 'Copied' : 'Copy API key'}
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Provider</CardTitle>
          <p className="text-sm text-muted-foreground">
            Connect SamGent to an LLM provider. OpenCode Go is supported.
          </p>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={saveProvider}>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label className="text-sm text-muted-foreground" htmlFor="provider-kind">
                  Provider
                </label>
                <select
                  id="provider-kind"
                  disabled
                  value={provider?.kind ?? 'opencode-go'}
                  className="min-h-11 w-full rounded-md border border-input bg-muted px-3 text-sm text-muted-foreground disabled:cursor-not-allowed"
                >
                  <option value="opencode-go">OpenCode Go</option>
                </select>
              </div>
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
                  placeholder="provider model id"
                  disabled={providerLoading || providerSaving}
                />
              </div>
              <div className="space-y-1">
                <label className="text-sm text-muted-foreground" htmlFor="provider-api-key">
                  API key
                </label>
                <Input
                  id="provider-api-key"
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={provider?.hasKey ? `•••• ${provider.keyPreview ?? ''}` : 'API key'}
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
            {providerNotice ? <p className="text-sm text-muted-foreground" role="status">{providerNotice}</p> : null}
            {providerTest ? (
              <p className={providerTest.ok ? 'text-sm text-emerald-400' : 'text-sm text-destructive'} role="status">
                {providerTest.ok
                  ? `OK · ${providerTest.reply ?? (providerTest.status ? `HTTP ${providerTest.status}` : 'Connected')}`
                  : providerTest.error ?? (providerTest.status ? `HTTP ${providerTest.status}` : 'Connection failed')}
              </p>
            ) : null}
            {providerError ? <p className="text-sm text-destructive" role="alert">{providerError}</p> : null}
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Advanced</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <Link to="/entities" className="text-primary hover:underline">
            Parsed entities from SMS
          </Link>
          <Link to="/search" className="text-primary hover:underline">
            Global search
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}
