import { describe, it, expect, vi, beforeEach } from 'vitest'
import { buildServer } from '../server'

const mockApp = {
  id: '00000000-0000-0000-0000-000000000001',
  name: 'Test App',
  apiKey: 'testapikey123',
  bundleId: null,
  platforms: ['ios', 'android'],
  config: {},
  isActive: true,
  createdAt: new Date('2026-01-01').toISOString(),
  updatedAt: new Date('2026-01-01').toISOString(),
}

// Chain builder: await edilebilir (thenable) VE zincirleme metodları destekler
function makeChain(resolveValue: unknown) {
  const promise = Promise.resolve(resolveValue)

  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      // await için thenable protokolü
      if (prop === 'then') return promise.then.bind(promise)
      if (prop === 'catch') return promise.catch.bind(promise)
      if (prop === 'finally') return promise.finally.bind(promise)
      if (prop === Symbol.toStringTag) return 'Promise'
      // returning() gibi terminal metodlar
      if (prop === 'returning') return () => promise
      // Diğer tüm zincirleme metodlar
      return (..._args: unknown[]) => new Proxy({}, handler)
    },
  }
  return new Proxy({}, handler)
}

vi.mock('../../db/postgres/client', () => ({
  db: {
    insert: vi.fn(),
    select: vi.fn(),
    update: vi.fn(),
  },
}))

// db mock'una erişim
async function getDb() {
  const mod = await import('../../db/postgres/client')
  return mod.db as unknown as {
    insert: ReturnType<typeof vi.fn>
    select: ReturnType<typeof vi.fn>
    update: ReturnType<typeof vi.fn>
  }
}

beforeEach(() => {
  vi.resetAllMocks()
  process.env.JWT_SECRET = 'test-secret'
  process.env.DATABASE_URL = 'postgresql://test'
})

describe('POST /api/apps', () => {
  it('creates app and returns 201 with api_key', async () => {
    const db = await getDb()
    db.insert.mockReturnValue(makeChain([mockApp]))

    const server = await buildServer()
    const res = await server.inject({
      method: 'POST',
      url: '/api/apps',
      payload: { name: 'Test App', platforms: ['ios', 'android'] },
    })

    expect(res.statusCode).toBe(201)
    const body = res.json()
    expect(body.name).toBe('Test App')
    expect(body.apiKey).toBeDefined()
  })

  it('returns 400 for missing platforms', async () => {
    const server = await buildServer()
    const res = await server.inject({
      method: 'POST',
      url: '/api/apps',
      payload: { name: 'Test App' },
    })

    expect(res.statusCode).toBe(400)
    expect(res.json().error.code).toBe('VALIDATION_ERROR')
  })
})

describe('GET /api/apps', () => {
  it('returns paginated list', async () => {
    const db = await getDb()

    // select().from().where().limit().offset() → [mockApp]
    // select({value:count()}).from().where() → [{value: '1'}]
    let callCount = 0
    db.select.mockImplementation(() => {
      callCount++
      const isCount = callCount % 2 === 0
      return makeChain(isCount ? [{ value: '1' }] : [mockApp])
    })

    const server = await buildServer()
    const res = await server.inject({ method: 'GET', url: '/api/apps' })

    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.data).toBeInstanceOf(Array)
    expect(body.meta).toMatchObject({ page: 1, limit: 20 })
  })
})

describe('GET /api/apps/:id', () => {
  it('returns app when found', async () => {
    const db = await getDb()
    db.select.mockReturnValue(makeChain([mockApp]))

    const server = await buildServer()
    const res = await server.inject({
      method: 'GET',
      url: `/api/apps/${mockApp.id}`,
    })

    expect(res.statusCode).toBe(200)
    expect(res.json().id).toBe(mockApp.id)
  })

  it('returns 404 when not found', async () => {
    const db = await getDb()
    db.select.mockReturnValue(makeChain([]))

    const server = await buildServer()
    const res = await server.inject({
      method: 'GET',
      url: '/api/apps/00000000-0000-0000-0000-000000000099',
    })

    expect(res.statusCode).toBe(404)
    expect(res.json().error.code).toBe('NOT_FOUND')
  })
})

describe('PATCH /api/apps/:id', () => {
  it('updates and returns the app', async () => {
    const db = await getDb()
    const updated = { ...mockApp, name: 'Updated' }
    db.select.mockReturnValue(makeChain([mockApp]))
    db.update.mockReturnValue(makeChain([updated]))

    const server = await buildServer()
    const res = await server.inject({
      method: 'PATCH',
      url: `/api/apps/${mockApp.id}`,
      payload: { name: 'Updated' },
    })

    expect(res.statusCode).toBe(200)
    expect(res.json().name).toBe('Updated')
  })

  it('returns 404 when app does not exist', async () => {
    const db = await getDb()
    db.select.mockReturnValue(makeChain([]))

    const server = await buildServer()
    const res = await server.inject({
      method: 'PATCH',
      url: '/api/apps/00000000-0000-0000-0000-000000000099',
      payload: { name: 'X' },
    })

    expect(res.statusCode).toBe(404)
  })
})

describe('DELETE /api/apps/:id', () => {
  it('soft deletes and returns 204', async () => {
    const db = await getDb()
    db.select.mockReturnValue(makeChain([mockApp]))
    db.update.mockReturnValue(makeChain([]))

    const server = await buildServer()
    const res = await server.inject({
      method: 'DELETE',
      url: `/api/apps/${mockApp.id}`,
    })

    expect(res.statusCode).toBe(204)
  })

  it('returns 404 when app does not exist', async () => {
    const db = await getDb()
    db.select.mockReturnValue(makeChain([]))

    const server = await buildServer()
    const res = await server.inject({
      method: 'DELETE',
      url: '/api/apps/00000000-0000-0000-0000-000000000099',
    })

    expect(res.statusCode).toBe(404)
  })
})
