import { timingSafeEqual } from 'node:crypto'

export interface BotStore {
  consumeLimit(keyId: string): Promise<{ allowed: boolean; retryAfter: number }>
}

export interface BotDependencies<T extends BotStore> {
  getApiKey(): string | undefined
  createStore(): T
  generatePassword(): string
  log?(code: string, requestId: string): void
}

export interface BotInput {
  // Correlation value only. Never pass this Discord ID to a persistent store.
  userId: string
  userName: string
}

export function botJson(body: unknown, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  })
}

export const botFailure = (status: number, error: string, headers?: Record<string, string>) => botJson({ error }, status, headers)
const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

async function readBody(request: Request): Promise<{ text: string } | { error: string; status: number }> {
  if (Number(request.headers.get('Content-Length')) > 4096) return { error: 'payload_too_large', status: 413 }
  const reader = request.body?.getReader()
  if (!reader) return { error: 'invalid_request', status: 400 }
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > 4096) {
        await reader.cancel().catch(() => {})
        return { error: 'payload_too_large', status: 413 }
      }
      chunks.push(value)
    }
    const bytes = new Uint8Array(length)
    let offset = 0
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength }
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
  } catch {
    return { error: 'invalid_request', status: 400 }
  } finally {
    reader.releaseLock()
  }
}

export function createBotHandler<T extends BotStore>(
  dependencies: BotDependencies<T>,
  operation: 'registration' | 'password_reset',
  action: (input: BotInput, store: T, log: (code: string) => void) => Promise<Response>,
) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== 'POST') return botFailure(405, 'method_not_allowed', { Allow: 'POST' })
    const requestId = crypto.randomUUID()
    const log = (code: string) => {
      if (dependencies.log) dependencies.log(code, requestId)
      else console.error(JSON.stringify({ code, requestId }))
    }
    try {
      const expected = dependencies.getApiKey()
      if (!expected || expected.length < 32 || expected.length > 256 || /[^\x21-\x7E]/.test(expected)) return botFailure(503, 'not_configured')
      const provided = request.headers.get('X-Registration-Key')
      if (!provided || provided.length > 256) return botFailure(401, 'unauthorized')
      const expectedHash = await digest(expected)
      if (!timingSafeEqual(expectedHash, await digest(provided))) return botFailure(401, 'unauthorized')
      let store: T
      try { store = dependencies.createStore() } catch {
        log(`${operation}_not_configured`)
        return botFailure(503, 'not_configured')
      }
      try {
        const keyId = Array.from(expectedHash, byte => byte.toString(16).padStart(2, '0')).join('')
        const limit = await store.consumeLimit(keyId)
        if (!limit.allowed) return botFailure(429, 'rate_limited', { 'Retry-After': String(Math.max(1, Math.ceil(limit.retryAfter))) })
      } catch {
        log(`${operation}_limit_unavailable`)
        return botFailure(503, 'temporarily_unavailable')
      }
      if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') return botFailure(415, 'unsupported_media_type')
      const body = await readBody(request)
      if ('error' in body) return botFailure(body.status, body.error)
      let input: unknown
      try { input = JSON.parse(body.text) } catch { return botFailure(400, 'invalid_request') }
      if (!input || typeof input !== 'object' || Array.isArray(input)) return botFailure(400, 'invalid_request')
      const fields = input as Record<string, unknown>
      if (Object.keys(fields).some(key => key !== 'userId' && key !== 'userName')) return botFailure(400, 'invalid_request')
      if (typeof fields.userId !== 'string' || !/^[0-9]+$/.test(fields.userId)) return botFailure(400, 'invalid_user_id')
      if (typeof fields.userName !== 'string') return botFailure(400, 'invalid_user_name')
      const userName = fields.userName.trim().toLowerCase()
      if (!/^[a-z0-9._-]{3,32}$/.test(userName)) return botFailure(400, 'invalid_user_name')
      return await action({ userId: fields.userId, userName }, store, log)
    } catch {
      log(`${operation}_failed`)
      return botFailure(500, operation === 'registration' ? 'create_failed' : 'reset_failed')
    }
  }
}
