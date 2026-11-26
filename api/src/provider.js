export function getProvider(db) {
  const row = db.prepare('SELECT * FROM llm_provider WHERE id = 1').get()
  const apiKey = row.api_key
  return {
    kind: row.kind,
    baseUrl: row.base_url,
    model: row.model,
    enabled: row.enabled === 1,
    updatedAt: row.updated_at,
    hasKey: Boolean(apiKey),
    keyPreview: apiKey ? `****${apiKey.slice(-4)}` : '',
  }
}

export function putProvider(db, body) {
  const row = db.prepare('SELECT * FROM llm_provider WHERE id = 1').get()
  const baseUrl = body.baseUrl == null ? row.base_url : String(body.baseUrl)
  const model = body.model == null ? row.model : String(body.model)
  const apiKey = typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : row.api_key
  const enabled = body.enabled == null ? row.enabled : body.enabled ? 1 : 0
  db.prepare(`
    UPDATE llm_provider
    SET kind = 'opencode-go', base_url = ?, model = ?, api_key = ?, enabled = ?, updated_at = datetime('now')
    WHERE id = 1
  `).run(baseUrl, model, apiKey, enabled)
  return getProvider(db)
}

export async function testProvider(db) {
  const row = db.prepare('SELECT * FROM llm_provider WHERE id = 1').get()
  if (!row.api_key) return { ok: false, error: 'no_api_key' }
  if (!row.model) return { ok: false, error: 'no_model' }
  if (!row.base_url) return { ok: false, error: 'no_base_url' }

  try {
    const response = await fetch(`${row.base_url}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${row.api_key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: row.model,
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 8,
      }),
      signal: AbortSignal.timeout(15000),
    })
    const responseText = await response.text()
    let payload
    try {
      payload = JSON.parse(responseText)
    } catch {
      payload = null
    }
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        error: payload?.error?.message || response.statusText || 'provider_request_failed',
      }
    }
    const reply = payload?.choices?.[0]?.message?.content
    if (typeof reply !== 'string') {
      return { ok: false, status: response.status, error: 'invalid_provider_response' }
    }
    return { ok: true, status: response.status, reply: reply.trim() }
  } catch (error) {
    return { ok: false, error: error?.message || 'provider_request_failed' }
  }
}
