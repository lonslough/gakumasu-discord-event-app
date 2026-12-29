import { createBotHandler, botFailure, botJson, type BotDependencies, type BotStore } from '../_shared/bot.ts'

export interface RegistrationStore extends BotStore {
  profileExists(userName: string): Promise<boolean>
  reserveUserId(userName: string): Promise<boolean>
  releaseUserId(userName: string): Promise<void>
  createAuth(userName: string, password: string): Promise<{ id: string } | { conflict: true }>
  createProfile(id: string, userName: string): Promise<void>
  deleteAuth(id: string): Promise<void>
}

export function createRegistrationHandler(dependencies: BotDependencies<RegistrationStore>) {
  return createBotHandler(dependencies, 'registration', async ({ userId, userName }, store, log) => {
    if (await store.profileExists(userName)) return botFailure(409, 'already_exists')
    if (!await store.reserveUserId(userName)) return botFailure(409, 'already_exists')
    try {
      if (await store.profileExists(userName)) return botFailure(409, 'already_exists')
      const password = dependencies.generatePassword()
      const created = await store.createAuth(userName, password)
      if ('conflict' in created) return botFailure(409, 'already_exists')
      try {
        await store.createProfile(created.id, userName)
      } catch {
        try { await store.deleteAuth(created.id) } catch { log('registration_cleanup_failed') }
        log('registration_profile_failed')
        return botFailure(500, 'create_failed')
      }
      return botJson({ status: 'created', userId, userName, password }, 201)
    } finally {
      try { await store.releaseUserId(userName) } catch { log('registration_reservation_release_failed') }
    }
  })
}
