import { timingSafeEqual } from 'node:crypto'

export interface RegistrationStore {
  consumeLimit(keyId: string): Promise<{ allowed: boolean; retryAfter: number }>
  profileExists(userId: string): Promise<boolean>
  reserveUserId(userId: string): Promise<boolean>
  releaseUserId(userId: string): Promise<void>
  createAuth(userId: string, password: string): Promise<{ id: string } | { conflict: true }>
  createProfile(id: string, userId: string): Promise<void>
  deleteAuth(id: string): Promise<void>
}

interface Dependencies {
  getApiKey(): string | undefined
  createStore(): RegistrationStore
  log?(code: string, requestId: string): void
}

const maxBodyBytes = 4096
const digest = async (value: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

function json(body: unknown, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  })
}

async function readBody(request: Request): Promise<{ text: string } | { error: string; status: number }> {
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) return { error: 'payload_too_large', status: 413 }
  const reader = request.body?.getReader()
  if (!reader) return { error: 'invalid_request', status: 400 }
  let length = 0
  const chunks: Uint8Array[] = []
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      length += value.byteLength
      if (length > maxBodyBytes) {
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

export function createRegistrationHandler(dependencies: Dependencies) {
  return async (request: Request): Promise<Response> => {
    const fail = (status: number, error: string, headers?: Record<string, string>) => json({ error }, status, headers)
    if (request.method !== 'POST') return fail(405, 'method_not_allowed', { Allow: 'POST' })
    const requestId = crypto.randomUUID()
    const log = (code: string) => {
      if (dependencies.log) dependencies.log(code, requestId)
      else console.error(JSON.stringify({ code, requestId }))
    }
    try {
      const expected = dependencies.getApiKey()
      if (!expected || expected.length < 32 || expected.length > 256 || /[^\x21-\x7E]/.test(expected)) return fail(503, 'not_configured')
      const provided = request.headers.get('X-Registration-Key')
      if (!provided || provided.length > 256) return fail(401, 'unauthorized')
      const expectedHash = await digest(expected)
      if (!timingSafeEqual(expectedHash, await digest(provided))) return fail(401, 'unauthorized')
      let store: RegistrationStore
      try { store = dependencies.createStore() } catch {
        log('registration_not_configured')
        return fail(503, 'not_configured')
      }
      try {
        const keyId = Array.from(expectedHash, byte => byte.toString(16).padStart(2, '0')).join('')
        const limit = await store.consumeLimit(keyId)
        if (!limit.allowed) return fail(429, 'rate_limited', { 'Retry-After': String(Math.max(1, Math.ceil(limit.retryAfter))) })
      } catch {
        log('registration_limit_unavailable')
        return fail(503, 'temporarily_unavailable')
      }
      if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return fail(415, 'unsupported_media_type')
      }
      const body = await readBody(request)
      if ('error' in body) return fail(body.status, body.error)
      let input: unknown
      try { input = JSON.parse(body.text) } catch { return fail(400, 'invalid_request') }
      if (!input || typeof input !== 'object' || Array.isArray(input)) return fail(400, 'invalid_request')
      const fields = input as Record<string, unknown>
      if (Object.keys(fields).some(key => key !== 'userId' && key !== 'password')) return fail(400, 'invalid_request')
      if (typeof fields.userId !== 'string') return fail(400, 'invalid_user_id')
      const userId = fields.userId.trim().toLowerCase()
      if (!/^[a-z0-9._-]{3,32}$/.test(userId)) return fail(400, 'invalid_user_id')
      const password = fields.password
      if (typeof password !== 'string' || password.length < 8 || password.length > 64 || /[^\x20-\x7E]/.test(password)
        || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) return fail(400, 'invalid_password')
      if (await store.profileExists(userId)) return fail(409, 'already_exists')
      if (!await store.reserveUserId(userId)) return fail(409, 'already_exists')
      try {
        if (await store.profileExists(userId)) return fail(409, 'already_exists')
        const created = await store.createAuth(userId, password)
        if ('conflict' in created) return fail(409, 'already_exists')
        try {
          await store.createProfile(created.id, userId)
        } catch {
          try { await store.deleteAuth(created.id) } catch { log('registration_cleanup_failed') }
          log('registration_profile_failed')
          return fail(500, 'create_failed')
        }
        return json({ status: 'created', userId }, 201)
      } finally {
        try { await store.releaseUserId(userId) } catch { log('registration_reservation_release_failed') }
      }
    } catch {
      log('registration_failed')
      return fail(500, 'create_failed')
    }
  }
}
