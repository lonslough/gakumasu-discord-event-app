// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { webcrypto } from 'node:crypto'
import { createRegistrationHandler, type RegistrationStore } from './handler.ts'

const key = 'test-only-registration-key-1234567890'
let configured: string | undefined
let store: RegistrationStore
let log: ReturnType<typeof vi.fn>
let factory: ReturnType<typeof vi.fn>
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
  handle = createRegistrationHandler({ getApiKey: () => configured, createStore: factory, log })
})

function request(body: unknown = { userId: '  New-User  ', password: ' Aa1234 ' }, headers: Record<string, string> = {}, method = 'POST') {
  return new Request('https://local.test/register-bot-user', {
    method, headers: { 'Content-Type': 'application/json', 'X-Registration-Key': key, ...headers },
    ...(method === 'GET' || method === 'OPTIONS' ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
}

describe('register-bot-user handler', () => {
  it('creates a user preserving spaces and returns no password or UUID', async () => {
    const response = await handle(request())
    expect(response.status).toBe(201)
    expect(await response.json()).toEqual({ status: 'created', userId: 'new-user' })
    expect(store.createAuth).toHaveBeenCalledWith('new-user', ' Aa1234 ')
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
    expect(response.headers.get('Retry-After')).toBe('13')
    expect(store.profileExists).not.toHaveBeenCalled()
  })
  it.each(['null', '[]', '{', '{}', '{"userId":"abc","password":"Aa123456","role":"admin"}'])('rejects malformed input %s', async body => {
    expect((await handle(request(body))).status).toBe(400)
    expect(store.consumeLimit).toHaveBeenCalledOnce()
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it.each([null, 123, 'ab', 'a'.repeat(33), 'a b', 'あいう'])('rejects invalid user ID', async userId => {
    const response = await handle(request({ userId, password: 'Aa123456' }))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_user_id' })
    expect(store.createAuth).not.toHaveBeenCalled()
  })
  it.each([null, 123, 'Aa12345', 'Aa1' + 'x'.repeat(62), 'lowercase1', 'UPPERCASE1', 'NoNumbers', '12345678', 'Aa123456\n', 'Aa123456\t', 'Aa123456あ', 'Aa12345\x7f'])('rejects invalid passwords without mutation', async password => {
    const response = await handle(request({ userId: 'example', password }))
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: 'invalid_password' })
    expect(store.profileExists).not.toHaveBeenCalled()
  })
  it.each(['Aa123456', 'Aa1' + 'x'.repeat(61), ' Aa1234 ', 'Aa1234!"\\/#'])('accepts valid password boundary and symbols', async password => {
    expect((await handle(request({ userId: 'example', password }))).status).toBe(201)
    expect(store.createAuth).toHaveBeenCalledWith('example', password)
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
    expect((await handle(request())).status).toBe(409)
    expect(store.createAuth).not.toHaveBeenCalled()
    expect(store.deleteAuth).not.toHaveBeenCalled()
  })
  it('maps the Auth uniqueness race to 409 without deleting anything', async () => {
    vi.mocked(store.createAuth).mockResolvedValue({ conflict: true })
    expect((await handle(request())).status).toBe(409)
    expect(store.createProfile).not.toHaveBeenCalled()
    expect(store.deleteAuth).not.toHaveBeenCalled()
    expect(store.releaseUserId).toHaveBeenCalledWith('new-user')
  })
  it('returns 409 for another in-flight request without creating Auth', async () => {
    vi.mocked(store.reserveUserId).mockResolvedValue(false)
    expect((await handle(request())).status).toBe(409)
    expect(store.createAuth).not.toHaveBeenCalled()
    expect(store.releaseUserId).not.toHaveBeenCalled()
  })
  it('rechecks for an existing account after acquiring the reservation', async () => {
    vi.mocked(store.profileExists).mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    expect((await handle(request())).status).toBe(409)
    expect(store.createAuth).not.toHaveBeenCalled()
    expect(store.releaseUserId).toHaveBeenCalledWith('new-user')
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
    vi.mocked(store.createAuth).mockRejectedValue(new Error(' Aa1234 ' + key))
    const response = await handle(request())
    expect(await response.json()).toEqual({ error: 'create_failed' })
    expect(JSON.stringify(log.mock.calls)).not.toContain(key)
    expect(JSON.stringify(log.mock.calls)).not.toContain('Aa1234')
  })
  it.each([false, true])('cleans up only newly created Auth after a profile failure (cleanup fails=%s)', async cleanupFails => {
    vi.mocked(store.createProfile).mockRejectedValue(new Error('profile failure'))
    if (cleanupFails) vi.mocked(store.deleteAuth).mockRejectedValue(new Error('cleanup detail'))
    const response = await handle(request())
    expect(response.status).toBe(500)
    expect(store.deleteAuth).toHaveBeenCalledExactlyOnceWith('new-auth-uuid')
    expect(log).toHaveBeenCalledWith('registration_profile_failed', expect.any(String))
    if (cleanupFails) expect(log).toHaveBeenCalledWith('registration_cleanup_failed', expect.any(String))
  })
})
