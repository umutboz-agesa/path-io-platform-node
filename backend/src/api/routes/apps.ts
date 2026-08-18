import type { FastifyInstance } from 'fastify'
import { randomBytes } from 'crypto'
import { z } from 'zod'
import { eq, ilike, and, count } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { apps, screens } from '../../db/postgres/schema'
import { AppError } from '../../shared/errors'

const bundleIdsSchema = z.object({
  ios: z.string().min(1).optional(),
  android: z.string().min(1).optional(),
}).optional()

const createAppSchema = z.object({
  name: z.string().min(1).max(100),
  platforms: z.array(z.enum(['ios', 'android'])).min(1),
  bundleIds: bundleIdsSchema,
  config: z.record(z.unknown()).optional(),
})

const updateAppSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  platforms: z.array(z.enum(['ios', 'android'])).optional(),
  bundleIds: bundleIdsSchema,
  config: z.record(z.unknown()).optional(),
})

const listQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().optional(),
})

export async function appsRoutes(server: FastifyInstance) {
  // POST /api/apps
  server.post('/apps', async (req, reply) => {
    const body = createAppSchema.parse(req.body)
    const apiKey = randomBytes(32).toString('hex')

    const [app] = await db
      .insert(apps)
      .values({
        name: body.name,
        apiKey,
        bundleIds: body.bundleIds ?? {},
        platforms: body.platforms,
        config: body.config ?? {},
      })
      .returning()

    return reply.status(201).send(app)
  })

  // GET /api/apps
  server.get('/apps', async (req, reply) => {
    const query = listQuerySchema.parse(req.query)
    const offset = (query.page - 1) * query.limit

    const where = and(
      eq(apps.isActive, true),
      query.search ? ilike(apps.name, `%${query.search}%`) : undefined,
    )

    const [rows, [{ value: total }]] = await Promise.all([
      db.select().from(apps).where(where).limit(query.limit).offset(offset),
      db.select({ value: count() }).from(apps).where(where),
    ])

    return reply.send({
      data: rows,
      meta: { page: query.page, limit: query.limit, total: Number(total) },
    })
  })

  // GET /api/apps/:id
  server.get<{ Params: { id: string } }>('/apps/:id', async (req, reply) => {
    const [app] = await db
      .select()
      .from(apps)
      .where(and(eq(apps.id, req.params.id), eq(apps.isActive, true)))

    if (!app) throw AppError.notFound('App not found')

    return reply.send(app)
  })

  // PATCH /api/apps/:id
  server.patch<{ Params: { id: string } }>('/apps/:id', async (req, reply) => {
    const body = updateAppSchema.parse(req.body)

    const [existing] = await db
      .select()
      .from(apps)
      .where(and(eq(apps.id, req.params.id), eq(apps.isActive, true)))

    if (!existing) throw AppError.notFound('App not found')

    const [updated] = await db
      .update(apps)
      .set({ ...body, updatedAt: new Date() })
      .where(eq(apps.id, req.params.id))
      .returning()

    return reply.send(updated)
  })

  // DELETE /api/apps/:id — soft delete
  server.delete<{ Params: { id: string } }>('/apps/:id', async (req, reply) => {
    const [existing] = await db
      .select()
      .from(apps)
      .where(and(eq(apps.id, req.params.id), eq(apps.isActive, true)))

    if (!existing) throw AppError.notFound('App not found')

    await db
      .update(apps)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(apps.id, req.params.id))

    return reply.status(204).send()
  })

  // GET /api/apps/:id/sdk-config
  server.get<{ Params: { id: string } }>('/apps/:id/sdk-config', async (req, reply) => {
    const [app] = await db
      .select()
      .from(apps)
      .where(and(eq(apps.id, req.params.id), eq(apps.isActive, true)))

    if (!app) throw AppError.notFound('App not found')

    const appScreens = await db
      .select()
      .from(screens)
      .where(eq(screens.appId, req.params.id))

    return reply.send({
      api_key: app.apiKey,
      config: app.config,
      screens: appScreens,
    })
  })
}
