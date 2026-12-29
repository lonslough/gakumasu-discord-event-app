// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { createRegistrationHandler, type RegistrationStore } from './handler.ts'

const key = 'test-only-registration-key-1234567890'
let configured: string | undefined
let store: RegistrationStore
let log: ReturnType<typeof vi.fn>
let factory: ReturnType<typeof vi.fn>
let generatePassword: ReturnType<typeof vi.fn>
let handle: ReturnType<typeof createRegistrationHandler>

beforeEach(() => {
  vi.stubGlobal('crypto', webcrypto)
  configured = key
  log = vi.fn()
  store = {
    consumeLimit: vi.fn().mockResolvedValue({ allowed: true, retryAfter: 0 }),
    profileExists: vi.fn().mockResolvedValue(false),
    reserveUserId: vi.fn().mockResolvedValue(true),
    releaseUserId: vi.fn().mockResolvedValue(undefined),
    createAuth: vi.fn().mockResolvedValue({ id: 'new-auth-uuid' }),
    createProfile: vi.fn().mockResolvedValue(undefined),
    deleteAuth: vi.fn().mockResolvedValue(undefined),
  }
  factory = vi.fn(() => store)
  generatePassword = vi.fn(() => 'GeneratedAb2')
  handle = createRegistrationHandler({ getApiKey: () => configured, createStore: factory, generatePassword, log })
})

function request(body: unknown = { userName: '  New-User  ' }, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('https://local.test/register-bot-user', {
    method, headers: { 'Content-Type': 'application/json', 'X-Registration-Key': key, ...headers },
    ...(method === 'GET' || method === 'OPTIONS' ? {} : { body: typeof body === 'string' ? body : JSON.stringify({ userId: '123456789012345678', ...body as Record<string, unknown> }) }),
  })
}

describe('register-bot-user handler', () => {
  it('rejects the old ID-only request', async () => {
    expect((await handle(request({ userId: '123456789012345678' }))).status).toBe(400)
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it.each([null, 123, '', 'abc', ' 123 ', '-123', '12.3'])('rejects invalid Discord ID %s', async userId => {
    const response = await handle(request({ userId, userName: 'valid-name' }))
    expect(await response.json()).toEqual({ error: 'invalid_user_id' })
    expect(response.status).toBe(400)
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it('echoes a Discord ID exactly without passing it to persistence', async () => {
    const response = await handle(request({ userId: '000123', userName: 'login-name' }))
    expect((await response.json()).userId).toBe('000123')
    expect(store.createProfile).toHaveBeenCalledWith('new-auth-uuid', 'login-name')
    expect(store.reserveUserId).toHaveBeenCalledWith('login-name')
    expect(store.createAuth).toHaveBeenCalledWith('login-name', 'GeneratedAb2')
  })
  it('accepts Discord ID and userName and returns the same generated password registered with Auth', async () => {
    const response = await handle(request())
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ status: 'created', userId: '123456789012345678', userName: 'new-user', password: 'GeneratedAb2' })
    expect(generatePassword).toHaveBeenCalledOnce()
    expect(store.createAuth).toHaveBeenCalledWith('new-user', 'GeneratedAb2')
    expect(store.createProfile).toHaveBeenCalledWith('new-auth-uuid', 'new-user')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull()
    expect(store.consumeLimit).toHaveBeenCalledWith(expect.stringMatching(/^[a-f0-9]{64}$/))
    expect(log).not.toHaveBeenCalled()
  })
  it.each(['GET', 'OPTIONS', 'PUT'])('rejects %s', async method => {
    const response = await handle(request({}, {}, method))
    expect(response.status).toBe(405)
    expect(response.headers.get('Allow')).toBe('POST')
    expect(factory).not.toHaveBeenCalled()
  })
  it.each([undefined, '', 'short', 'a'.repeat(257), 'a'.repeat(32) + '\n'])('fails closed on invalid server key', async value => {
    configured = value
    expect((await handle(request())).status).toBe(503)
    expect(factory).not.toHaveBeenCalled()
  })
  it.each(['', 'wrong', 'a'.repeat(257)])('rejects invalid caller key before DB or body parsing', async value => {
    expect((await handle(request('not json', { 'X-Registration-Key': value }))).status).toBe(401)
    expect(factory).not.toHaveBeenCalled()
  })
  it('does not accept a management JWT instead of a dedicated key', async () => {
    const input = request()
    input.headers.delete('X-Registration-Key')
    input.headers.set('Authorization', 'Bearer admin-or-service-jwt')
    expect((await handle(input)).status).toBe(401)
    expect(factory).not.toHaveBeenCalled()
  })
  it('rejects without backend configuration', async () => {
    factory.mockImplementation(() => { throw new Error(key) })
    expect((await handle(request())).status).toBe(503)
    expect(JSON.stringify(log.mock.calls)).not.toContain(key)
  })
  it('rejects if the shared limiter fails', async () => {
    vi.mocked(store.consumeLimit).mockRejectedValue(new Error('private DB detail'))
    const response = await handle(request())
    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({ error: 'temporarily_unavailable' })
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it('returns Retry-After and does not read or create after the limit', async () => {
    vi.mocked(store.consumeLimit).mockResolvedValue({ allowed: false, retryAfter: 12.2 })
    const response = await handle(request('invalid json'))
    expect(response.status).toBe(429)
    expect(await response.json()).toEqual({ error: 'rate_limited' })
    expect(response.headers.get('Retry-After')).toBe('13')
    expect(store.profileExists).not.toHaveBeenCalled()
  })
  it.each(['null', '[]', '{', '{}', '{"userName":"abc","password":"Aa123456","role":"admin"}'])('rejects malformed input %s', async body => {
    expect((await handle(request(body))).status).toBe(400)
    expect(store.consumeLimit).toHaveBeenCalledOnce()
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it.each([null, 123, 'ab', 'a'.repeat(33), 'a b', 'あいう'])('rejects invalid login userName', async userName => {
    const response = await handle(request({ userName }))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_user_name' })
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it.each([null, 123, '', 'Aa123456'])('rejects a supplied password field without generation or mutation', async password => {
    const response = await handle(request({ userName: 'example', password }))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_request' })
    expect(store.profileExists).not.toHaveBeenCalled()
    expect(generatePassword).not.toHaveBeenCalled()
  })
  it('generates separately for each new registration', async () => {
    generatePassword.mockReturnValueOnce('FirstPass2Ab').mockReturnValueOnce('NextPass3Abc')
    const first = await handle(request({ userName: 'first-user' }))
    const second = await handle(request({ userName: 'second-user' }))
    expect((await first.json()).password).toBe('FirstPass2Ab')
    expect((await second.json()).password).toBe('NextPass3Abc')
    expect(store.createAuth).toHaveBeenNthCalledWith(1, 'first-user', 'FirstPass2Ab')
    expect(store.createAuth).toHaveBeenNthCalledWith(2, 'second-user', 'NextPass3Abc')
    expect(generatePassword).toHaveBeenCalledTimes(2)
  })
  it('creates no Auth when password generation fails and releases the reservation', async () => {
    generatePassword.mockImplementation(() => { throw new Error('random unavailable') })
    const response = await handle(request())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'create_failed' })
    expect(store.createAuth).not.toHaveBeenCalled()
    expect(store.releaseUserId).toHaveBeenCalledWith('new-user')
  })
  it('rejects non-JSON but counts the attempt', async () => {
    expect((await handle(request('abc', { 'Content-Type': 'text/plain' }))).status).toBe(415)
    expect(store.consumeLimit).toHaveBeenCalledOnce()
  })
  it('rejects declared payload above 4KiB', async () => {
    expect((await handle(request({}, { 'Content-Length': '4097' }))).status).toBe(413)
  })
  it('bounds chunked body even without Content-Length', async () => {
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(4097)); controller.close() } })
    const input = new Request('https://local.test', { method: 'POST', headers: { 'X-Registration-Key': key, 'Content-Type': 'application/json' }, body: stream, duplex: 'half' } as RequestInit)
    expect((await handle(input)).status).toBe(413)
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it('does not overwrite an existing profile', async () => {
    vi.mocked(store.profileExists).mockResolvedValue(true)
    const response = await handle(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'already_exists' })
    expect(store.createAuth).not.toHaveBeenCalled()
    expect(store.deleteAuth).not.toHaveBeenCalled()
    expect(generatePassword).not.toHaveBeenCalled()
  })
  it('maps the Auth uniqueness race to 409 without deleting anything', async () => {
    vi.mocked(store.createAuth).mockResolvedValue({ conflict: true })
    const response = await handle(request())
    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({ error: 'already_exists' })
    expect(store.createProfile).not.toHaveBeenCalled()
    expect(store.deleteAuth).not.toHaveBeenCalled()
    expect(store.releaseUserId).toHaveBeenCalledWith('new-user')
  })
  it('returns 409 for another in-flight request without creating Auth', async () => {
    vi.mocked(store.reserveUserId).mockResolvedValue(false)
    expect((await handle(request())).status).toBe(409)
    expect(store.createAuth).not.toHaveBeenCalled()
    expect(store.releaseUserId).not.toHaveBeenCalled()
    expect(generatePassword).not.toHaveBeenCalled()
  })
  it('rechecks for an existing account after acquiring the reservation', async () => {
    vi.mocked(store.profileExists).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    expect((await handle(request())).status).toBe(409)
    expect(store.createAuth).not.toHaveBeenCalled()
    expect(store.releaseUserId).toHaveBeenCalledWith('new-user')
    expect(generatePassword).not.toHaveBeenCalled()
  })
  it('fails closed on reservation errors', async () => {
    vi.mocked(store.reserveUserId).mockRejectedValue(new Error('private DB error'))
    expect((await handle(request())).status).toBe(500)
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it('records a failed reservation release without undoing a completed account', async () => {
    vi.mocked(store.releaseUserId).mockRejectedValue(new Error('private DB error'))
    expect((await handle(request())).status).toBe(201)
    expect(log).toHaveBeenCalledWith('registration_reservation_release_failed', expect.any(String))
    expect(store.deleteAuth).not.toHaveBeenCalled()
  })
  it('fails closed on profile lookup errors', async () => {
    vi.mocked(store.profileExists).mockRejectedValue(new Error('private lookup'))
    expect((await handle(request())).status).toBe(500)
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it('does not leak failed Auth creation details', async () => {
    vi.mocked(store.createAuth).mockRejectedValue(new Error('GeneratedAb2' + key))
    const response = await handle(request())
    expect(await response.json()).toEqual({ error: 'create_failed' })
    expect(JSON.stringify(log.mock.calls)).not.toContain(key)
    expect(JSON.stringify(log.mock.calls)).not.toContain('GeneratedAb2')
  })
  it.each([false, true])('cleans up only newly created Auth after a profile failure (cleanup fails=%s)', async cleanupFails => {
    vi.mocked(store.createProfile).mockRejectedValue(new Error('profile failure'))
    if (cleanupFails) vi.mocked(store.deleteAuth).mockRejectedValue(new Error('cleanup detail'))
    const response = await handle(request())
    expect(response.status).toBe(500)
    expect(await response.json()).toEqual({ error: 'create_failed' })
    expect(JSON.stringify(log.mock.calls)).not.toContain('GeneratedAb2')
    expect(store.deleteAuth).toHaveBeenCalledExactlyOnceWith('new-auth-uuid')
    expect(log).toHaveBeenCalledWith('registration_profile_failed', expect.any(String))
    if (cleanupFails) expect(log).toHaveBeenCalledWith('registration_cleanup_failed', expect.any(String))
  })
})
