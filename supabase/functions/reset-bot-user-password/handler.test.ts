// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { createPasswordResetHandler, type PasswordResetStore } from './handler.ts'

const key = 'test-only-registration-key-1234567890'
let configured: string | undefined
let store: PasswordResetStore
let log: ReturnType<typeof vi.fn>
let factory: ReturnType<typeof vi.fn>
let generatePassword: ReturnType<typeof vi.fn>
let handle: ReturnType<typeof createPasswordResetHandler>

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  configured = key
  log = vi.fn()
  store = {
    consumeLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfter: 0 }),
    getProfile: vi.fn().mockResolvedValue({ id: 'auth-uuid', role: 'user' }),
    reserveUserName: vi.fn().mockResolvedValue(true),
    releaseUserName: vi.fn().mockResolvedValue(undefined),
    updatePassword: vi.fn().mockResolvedValue(undefined),
  }
  factory = vi.fn(() => store)
  generatePassword = vi.fn(() => 'GeneratedAb2')
  handle = createPasswordResetHandler({ getApiKey: () => configured, createStore: factory, generatePassword, log })
})

function request(body: unknown = { userId: '123456789012345678', userName: '  Existing-User  ' }, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('https://local.test/reset-bot-user-password', {
    method, headers: { 'Content-Type': 'application/json', 'X-Registration-Key': key, ...headers },
    ...(method === 'GET' || method === 'OPTIONS' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
}

describe('reset-bot-user-password handler', () => {
  it('looks up userName and echoes Discord ID without storing it', async () => {
    const response = await handle(request())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'reset', userId: '123456789012345678', userName: 'existing-user', password: 'GeneratedAb2' })
    expect(store.getProfile).toHaveBeenNthCalledWith(1, 'existing-user')
    expect(store.getProfile).toHaveBeenNthCalledWith(2, 'existing-user')
    expect(store.reserveUserName).toHaveBeenCalledWith('existing-user')
    expect(store.updatePassword).toHaveBeenCalledExactlyOnceWith('auth-uuid', 'GeneratedAb2')
    expect(store.releaseUserName).toHaveBeenCalledWith('existing-user')
    expect(generatePassword).toHaveBeenCalledOnce()
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(log).not.toHaveBeenCalled()
  })
  it('generates again on retry, including when the supplied Discord ID changes', async () => {
    generatePassword.mockReturnValueOnce('FirstPass2Ab').mockReturnValueOnce('SecondPass3A')
    const first = await handle(request())
    const second = await handle(request({ userId: '999999999999999999', userName: 'existing-user' }))
    expect((await first.json()).password).toBe('FirstPass2Ab')
    expect(await second.json()).toEqual({ status: 'reset', userId: '999999999999999999', userName: 'existing-user', password: 'SecondPass3A' })
    expect(store.updatePassword).toHaveBeenNthCalledWith(2, 'auth-uuid', 'SecondPass3A')
  })
  it.each(['GET', 'OPTIONS', 'PUT'])('rejects %s before creating a store', async method => {
    const response = await handle(request({}, {}, method))
    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('POST')
    expect(factory).not.toHaveBeenCalled()
  })
  it.each(['', 'wrong', 'a'.repeat(257)])('rejects invalid caller key %s', async value => {
    expect((await handle(request('{', { 'X-Registration-Key': value }))).status).toBe(401)
    expect(factory).not.toHaveBeenCalled()
  })
  it('does not accept a JWT as an alternative to the Bot key', async () => {
    const input = request()
    input.headers.delete('X-Registration-Key')
    input.headers.set('Authorization', 'Bearer admin-jwt')
    expect((await handle(input)).status).toBe(401)
    expect(factory).not.toHaveBeenCalled()
  })
  it('fails closed on server key or backend configuration errors', async () => {
    configured = undefined
    expect((await handle(request())).status).toBe(503)
    configured = key
    factory.mockImplementation(() => { throw new Error(key) })
    expect((await handle(request())).status).toBe(503)
    expect(JSON.stringify(log.mock.calls)).not.toContain(key)
  })
  it('does not read profiles when the shared limiter fails or rejects', async () => {
    vi.mocked(store.consumeLimit).mockRejectedValueOnce(new Error('private details'))
    const failed = await handle(request())
    expect(failed.status).toBe(503)
    expect(await failed.json()).toEqual({ error: 'temporarily_unavailable' })
    vi.mocked(store.consumeLimit).mockResolvedValue({ allowed: false, retryAfter: 2.1 })
    const limited = await handle(request('{'))
    expect(limited.status).toBe(429)
    expect(limited.headers.get('Retry-After')).toBe('3')
    expect(store.getProfile).not.toHaveBeenCalled()
  })
  it.each(['null', '[]', '{}', '{', '{"userId":"123"}', '{"userId":123,"userName":"user"}', '{"userId":"123","userName":"user","password":"ignored"}'])('rejects malformed input %s', async body => {
    expect((await handle(request(body))).status).toBe(400)
    expect(store.consumeLimit).toHaveBeenCalledOnce()
    expect(store.getProfile).not.toHaveBeenCalled()
  })
  it('retains the HTTP protocol boundaries', async () => {
    expect((await handle(request('{}', { 'Content-Type': 'text/plain' }))).status).toBe(415)
    expect((await handle(request('x'.repeat(4097)))).status).toBe(413)
    expect(store.updatePassword).not.toHaveBeenCalled()
  })
  it.each([null, { id: 'auth-uuid', role: 'admin' }])('rejects missing or privileged target before reservation', async profile => {
    vi.mocked(store.getProfile).mockResolvedValue(profile)
    expect((await handle(request())).status).toBe(profile ? 403 : 404)
    expect(store.reserveUserName).not.toHaveBeenCalled()
    expect(store.updatePassword).not.toHaveBeenCalled()
    expect(generatePassword).not.toHaveBeenCalled()
  })
  it('rejects an in-progress target without releasing another worker reservation', async () => {
    vi.mocked(store.reserveUserName).mockResolvedValue(false)
    const response = await handle(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'operation_in_progress' })
    expect(store.releaseUserName).not.toHaveBeenCalled()
    expect(store.updatePassword).not.toHaveBeenCalled()
  })
  it.each([null, { id: 'auth-uuid', role: 'admin' }, { id: 'replaced-uuid', role: 'user' }])('revalidates profile after acquiring reservation (%s)', async latest => {
    vi.mocked(store.getProfile).mockResolvedValueOnce({ id: 'auth-uuid', role: 'user' }).mockResolvedValueOnce(latest)
    const response = await handle(request())
    expect(response.status).toBe(!latest ? 404 : latest.role !== 'user' ? 403 : 409)
    expect(store.updatePassword).not.toHaveBeenCalled()
    expect(store.releaseUserName).toHaveBeenCalledWith('existing-user')
  })
  it.each(['lookup', 'reservation', 'generation', 'update'])('returns a fixed error without exposing details on %s failure', async where => {
    const detail = key + ' GeneratedAb2 private'
    if (where === 'lookup') vi.mocked(store.getProfile).mockRejectedValue(new Error(detail))
    if (where === 'reservation') vi.mocked(store.reserveUserName).mockRejectedValue(new Error(detail))
    if (where === 'generation') generatePassword.mockImplementation(() => { throw new Error(detail) })
    if (where === 'update') vi.mocked(store.updatePassword).mockRejectedValue(new Error(detail))
    const response = await handle(request())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'reset_failed' })
    expect(JSON.stringify(log.mock.calls)).not.toContain(key)
    expect(JSON.stringify(log.mock.calls)).not.toContain('GeneratedAb2')
    if (where === 'generation' || where === 'update') expect(store.releaseUserName).toHaveBeenCalledWith('existing-user')
  })
  it('does not undo a successful update when cleanup fails', async () => {
    vi.mocked(store.releaseUserName).mockRejectedValue(new Error('private detail'))
    expect((await handle(request())).status).toBe(200)
    expect(store.updatePassword).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith('password_reset_reservation_release_failed', expect.any(String))
  })
})
