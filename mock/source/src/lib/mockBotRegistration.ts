// v24: contract preview only. No network, real credentials or Discord ID storage.
import { generateSecurePassword } from './password'

export type BotAuthentication = 'valid' | 'missing' | 'invalid'
export type BotScenario = 'normal' | 'unconfigured' | 'failure' | 'busy'
export type BotOperation = 'register' | 'reset'
export type BotPreviewResponse = {
  status: number
  body: Record<string, string>
  headers?: Record<string, string>
}

export function createBotRegistrationPreview(options: {
  users: () => { user_id: string; role: string }[]
  onCreated: (userName: string) => void
  now?: () => number
  delay?: () => Promise<void>
}) {
  const now = options.now ?? Date.now
  const delay = options.delay ?? (() => new Promise<void>(resolve => setTimeout(resolve, 600)))
  const attempts: Record<BotOperation, number[]> = { register: [], reset: [] }
  const inProgress = new Set<string>()
  return {
    resetLimit(operation: BotOperation) { attempts[operation] = [] },
    async request(body: string, authentication: BotAuthentication, scenario: BotScenario = 'normal', operation: BotOperation = 'register'): Promise<BotPreviewResponse> {
      const fail = (status: number, error: string): BotPreviewResponse => ({ status, body: { error } })
      if (scenario === 'unconfigured') return fail(503, 'not_configured')
      if (authentication !== 'valid') return fail(401, 'unauthorized')
      const timestamp = now()
      attempts[operation] = attempts[operation].filter(time => time > timestamp - 60_000)
      if (attempts[operation].length >= 10) {
        const retryAfter = String(Math.max(1, Math.ceil((attempts[operation][0] + 60_000 - timestamp) / 1000)))
        return { ...fail(429, 'rate_limited'), headers: { 'Retry-After': retryAfter } }
      }
      attempts[operation].push(timestamp)
      if (new TextEncoder().encode(body).byteLength > 4096) return fail(413, 'payload_too_large')
      let parsed: unknown
      try { parsed = JSON.parse(body) } catch { return fail(400, 'invalid_request') }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return fail(400, 'invalid_request')
      const input = parsed as Record<string, unknown>
      if (Object.keys(input).some(key => key !== 'userId' && key !== 'userName')) return fail(400, 'invalid_request')
      if (typeof input.userId !== 'string' || !/^[0-9]+$/.test(input.userId)) return fail(400, 'invalid_user_id')
      if (typeof input.userName !== 'string') return fail(400, 'invalid_user_name')
      const userName = input.userName.trim().toLowerCase()
      if (!/^[a-z0-9._-]{3,32}$/.test(userName)) return fail(400, 'invalid_user_name')
      const profile = options.users().find(user => user.user_id === userName)
      if (operation === 'register' && profile) return fail(409, 'already_exists')
      if (operation === 'reset' && !profile) return fail(404, 'not_found')
      if (operation === 'reset' && profile?.role !== 'user') return fail(403, 'forbidden')
      if (inProgress.has(userName) || (operation === 'reset' && scenario === 'busy')) return fail(409, 'operation_in_progress')
      inProgress.add(userName)
      try {
        await delay()
        if (scenario === 'failure') return fail(500, operation === 'register' ? 'create_failed' : 'reset_failed')
        const password = generateSecurePassword()
        if (operation === 'register') options.onCreated(userName)
        // userId is echoed only. No ID association or password is retained here.
        return {
          status: operation === 'register' ? 201 : 200,
          body: { status: operation === 'register' ? 'created' : 'reset', userId: input.userId, userName, password },
        }
      } finally {
        inProgress.delete(userName)
      }
    },
  }
}
