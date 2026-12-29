import { createBotHandler, botFailure, botJson, type BotDependencies, type BotStore } from '../_shared/bot.ts'

export interface PasswordResetStore extends BotStore {
  getProfile(userName: string): Promise<{ id: string; role: string } | null>
  reserveUserName(userName: string): Promise<boolean>
  releaseUserName(userName: string): Promise<void>
  updatePassword(id: string, password: string): Promise<void>
}

export function createPasswordResetHandler(dependencies: BotDependencies<PasswordResetStore>) {
  return createBotHandler(dependencies, 'password_reset', async ({ userId, userName }, store, log) => {
    const profile = await store.getProfile(userName)
    if (!profile) return botFailure(404, 'not_found')
    if (profile.role !== 'user') return botFailure(403, 'forbidden')
    if (!await store.reserveUserName(userName)) return botFailure(409, 'operation_in_progress')
    try {
      // Revalidate after the reservation: an account can be removed or change role.
      const latest = await store.getProfile(userName)
      if (!latest) return botFailure(404, 'not_found')
      if (latest.role !== 'user') return botFailure(403, 'forbidden')
      if (latest.id !== profile.id) return botFailure(409, 'operation_in_progress')
      const password = dependencies.generatePassword()
      await store.updatePassword(latest.id, password)
      return botJson({ status: 'reset', userId, userName, password }, 200)
    } finally {
      try { await store.releaseUserName(userName) } catch { log('password_reset_reservation_release_failed') }
    }
  })
}
