// v22 contract preview only. No network, real authentication or password storage.
export type BotAuthentication = 'valid' | 'missing' | 'invalid'
export type BotScenario = 'normal' | 'unconfigured' | 'failure'
export type BotPreviewResponse = {
  status: number
  body: Record<string, string>
  headers?: Record<string, string>
}

export function createBotRegistrationPreview(options: {
  existingIds: () => string[]
  onCreated: (userId: string) => void
  now?: () => number
}) {
  const now = options.now ?? Date.now
  let attempts: number[] = []
  return {
    resetLimit() { attempts = [] },
    request(body: string, authentication: BotAuthentication, scenario: BotScenario = 'normal'): BotPreviewResponse {
      const fail = (status: number, error: string): BotPreviewResponse => ({ status, body: { error } })
      if (scenario === 'unconfigured') return fail(503, 'not_configured')
      if (authentication !== 'valid') return fail(401, 'unauthorized')
      const timestamp = now()
      attempts = attempts.filter(time => time > timestamp - 60_000)
      if (attempts.length >= 10) {
        const retryAfter = String(Math.max(1, Math.ceil((attempts[0] + 60_000 - timestamp) / 1000)))
        return { ...fail(429, 'rate_limited'), headers: { 'Retry-After': retryAfter } }
      }
      attempts.push(timestamp)
      let parsed: unknown
      try { parsed = JSON.parse(body) } catch { return fail(400, 'invalid_request') }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail(400, 'invalid_request')
      const input = parsed as Record<string, unknown>
      if (Object.keys(input).some(key => key !== 'userId' && key !== 'password')) return fail(400, 'invalid_request')
      if (typeof input.userId !== 'string') return fail(400, 'invalid_user_id')
      const userId = input.userId.trim().toLowerCase()
      if (!/^[a-z0-9._-]{3,32}$/.test(userId)) return fail(400, 'invalid_user_id')
      const password = input.password
      if (typeof password !== 'string' || password.length < 8 || password.length > 64 || /[^\x20-\x7E]/.test(password)
        || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/[0-9]/.test(password)) return fail(400, 'invalid_password')
      if (options.existingIds().includes(userId)) return fail(409, 'already_exists')
      if (scenario === 'failure') return fail(500, 'create_failed')
      options.onCreated(userId)
      return { status: 201, body: { status: 'created', userId } }
    },
  }
}
