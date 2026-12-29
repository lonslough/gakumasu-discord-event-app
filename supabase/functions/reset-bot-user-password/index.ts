import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.110.8'
import { generatePassword } from '../_shared/admin.ts'
import { createPasswordResetHandler, type PasswordResetStore } from './handler.ts'

function createStore(): PasswordResetStore {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('not_configured')
  // A request's work must finish well before the shared five-minute reservation.
  const startedAt = performance.now()
  const deadline = AbortSignal.timeout(60_000)
  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, init) => fetch(input, {
      ...init, signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
    }) },
  })
  const owner = crypto.randomUUID()
  return {
    async consumeLimit(keyId) {
      const { data, error } = await client.rpc('consume_bot_password_reset_limit', { p_key_id: keyId })
      if (error || !data || typeof data.allowed !== 'boolean' || !Number.isFinite(data.retry_after)) throw new Error('limit_unavailable')
      return { allowed: data.allowed, retryAfter: data.retry_after }
    },
    async getProfile(userName) {
      const { data, error } = await client.from('profiles').select('id,role').eq('user_id', userName).maybeSingle()
      if (error) throw new Error('lookup_failed')
      return data
    },
    async reserveUserName(userName) {
      const { data, error } = await client.rpc('reserve_bot_registration', { p_user_id: userName, p_owner: owner })
      if (error || typeof data !== 'boolean') throw new Error('reservation_unavailable')
      return data
    },
    async releaseUserName(userName) {
      // Use a separately bounded cleanup even if the main request has timed out.
      const cleanup = createClient(url, key, {
        auth: { autoRefreshToken: false, persistSession: false },
        global: { fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(10_000) }) },
      })
      const { error } = await cleanup.rpc('release_bot_registration', { p_user_id: userName, p_owner: owner })
      if (error) throw new Error('reservation_release_failed')
    },
    async updatePassword(id, password) {
      if (deadline.aborted || performance.now() - startedAt >= 60_000) throw new Error('request_expired')
      const { error } = await client.auth.admin.updateUserById(id, { password })
      if (error) throw new Error('auth_update_failed')
    },
  }
}

Deno.serve(createPasswordResetHandler({ getApiKey: () => Deno.env.get('BOT_REGISTRATION_API_KEY'), createStore, generatePassword }))
