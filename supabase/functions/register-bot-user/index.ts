import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.110.8'
import { generatePassword, internalEmailForUserId } from '../_shared/admin.ts'
import { createRegistrationHandler, type RegistrationStore } from './handler.ts'

function createStore(): RegistrationStore {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('not_configured')
  const client = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } })
  const reservationOwner = crypto.randomUUID()
  return {
    async consumeLimit(keyId) {
      const { data, error } = await client.rpc('consume_bot_registration_limit', { p_key_id: keyId })
      if (error || !data || typeof data.allowed !== 'boolean' || !Number.isFinite(data.retry_after)) throw new Error('limit_unavailable')
      return { allowed: data.allowed, retryAfter: data.retry_after }
    },
    async profileExists(userName) {
      const { data, error } = await client.from('profiles').select('id').eq('user_id', userName).maybeSingle()
      if (error) throw new Error('lookup_failed')
      return data !== null
    },
    async reserveUserId(userName) {
      const { data, error } = await client.rpc('reserve_bot_registration', { p_user_id: userName, p_owner: reservationOwner })
      if (error || typeof data !== 'boolean') throw new Error('reservation_unavailable')
      return data
    },
    async releaseUserId(userName) {
      const { error } = await client.rpc('release_bot_registration', { p_user_id: userName, p_owner: reservationOwner })
      if (error) throw new Error('reservation_release_failed')
    },
    async createAuth(userName, password) {
      const { data, error } = await client.auth.admin.createUser({ email: internalEmailForUserId(userName), password, email_confirm: true })
      if (error?.code === 'email_exists' || error?.code === 'user_already_exists') return { conflict: true }
      if (error || !data.user) throw new Error('auth_create_failed')
      return { id: data.user.id }
    },
    async createProfile(id, userName) {
      const { error } = await client.from('profiles').insert({ id, user_id: userName, role: 'user' })
      if (error) throw new Error('profile_create_failed')
    },
    async deleteAuth(id) {
      const { error } = await client.auth.admin.deleteUser(id)
      if (error) throw new Error('auth_cleanup_failed')
    },
  }
}

Deno.serve(createRegistrationHandler({ getApiKey: () => Deno.env.get('BOT_REGISTRATION_API_KEY'), createStore, generatePassword }))
