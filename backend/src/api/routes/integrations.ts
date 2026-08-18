import { PubSub } from '@google-cloud/pubsub'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { eq, and } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { integrations, apps } from '../../db/postgres/schema'
import { AppError } from '../../shared/errors'

const gclConfigSchema = z.object({
  projectId: z.string().min(1),
  subscriptionName: z.string().min(1),
  logFilter: z.string().optional(),
})

const gclCredentialsSchema = z.object({
  type: z.literal('service_account'),
  project_id: z.string().min(1),
  private_key_id: z.string().min(1),
  private_key: z.string().min(1),
  client_email: z.string().email(),
  client_id: z.string().min(1),
  auth_uri: z.string().url(),
  token_uri: z.string().url(),
}).passthrough()

const createIntegrationSchema = z.object({
  type: z.enum(['gcl']),
  config: gclConfigSchema,
  credentials: gclCredentialsSchema,
  isActive: z.boolean().optional().default(false),
})

const updateIntegrationSchema = z.object({
  config: gclConfigSchema.optional(),
  credentials: gclCredentialsSchema.optional(),
  isActive: z.boolean().optional(),
})

function maskCredentials(creds: Record<string, unknown>) {
  const { private_key, private_key_id, ...safe } = creds
  return {
    ...safe,
    private_key: '••••••••',
    private_key_id: String(private_key_id ?? '').slice(0, 8) + '••••••••',
  }
}

export async function integrationRoutes(server: FastifyInstance) {
  // GET /api/v1/apps/:appId/integrations
  server.get<{ Params: { appId: string } }>('/apps/:appId/integrations', async (req, reply) => {
    const [app] = await db.select({ id: apps.id }).from(apps).where(eq(apps.id, req.params.appId))
    if (!app) throw AppError.notFound('App not found')

    const rows = await db
      .select()
      .from(integrations)
      .where(eq(integrations.appId, req.params.appId))

    const masked = rows.map((r) => ({
      ...r,
      credentials: r.credentials && Object.keys(r.credentials as object).length > 0
        ? maskCredentials(r.credentials as Record<string, unknown>)
        : {},
    }))

    return reply.send(masked)
  })

  // POST /api/v1/apps/:appId/integrations
  server.post<{ Params: { appId: string } }>('/apps/:appId/integrations', async (req, reply) => {
    const [app] = await db.select({ id: apps.id }).from(apps).where(eq(apps.id, req.params.appId))
    if (!app) throw AppError.notFound('App not found')

    const body = createIntegrationSchema.parse(req.body)

    const [existing] = await db
      .select({ id: integrations.id })
      .from(integrations)
      .where(and(eq(integrations.appId, req.params.appId), eq(integrations.type, body.type)))

    if (existing) throw AppError.conflict('Integration already exists for this type')

    const [row] = await db
      .insert(integrations)
      .values({
        appId: req.params.appId,
        type: body.type,
        config: body.config,
        credentials: body.credentials,
        isActive: body.isActive,
        status: 'pending',
      })
      .returning()

    return reply.status(201).send({
      ...row,
      credentials: maskCredentials(body.credentials as Record<string, unknown>),
    })
  })

  // PUT /api/v1/apps/:appId/integrations/:id
  server.put<{ Params: { appId: string; id: string } }>('/apps/:appId/integrations/:id', async (req, reply) => {
    const body = updateIntegrationSchema.parse(req.body)

    const [existing] = await db
      .select()
      .from(integrations)
      .where(and(eq(integrations.id, req.params.id), eq(integrations.appId, req.params.appId)))

    if (!existing) throw AppError.notFound('Integration not found')

    const updateData: Partial<typeof integrations.$inferInsert> = {
      updatedAt: new Date(),
      status: 'pending',
      lastError: null,
    }
    if (body.config) updateData.config = body.config
    if (body.credentials) updateData.credentials = body.credentials
    if (body.isActive !== undefined) updateData.isActive = body.isActive

    const [row] = await db
      .update(integrations)
      .set(updateData)
      .where(eq(integrations.id, req.params.id))
      .returning()

    const creds = (row.credentials ?? {}) as Record<string, unknown>
    return reply.send({
      ...row,
      credentials: Object.keys(creds).length > 0 ? maskCredentials(creds) : {},
    })
  })

  // DELETE /api/v1/apps/:appId/integrations/:id
  server.delete<{ Params: { appId: string; id: string } }>('/apps/:appId/integrations/:id', async (req, reply) => {
    const [existing] = await db
      .select({ id: integrations.id })
      .from(integrations)
      .where(and(eq(integrations.id, req.params.id), eq(integrations.appId, req.params.appId)))

    if (!existing) throw AppError.notFound('Integration not found')

    await db.delete(integrations).where(eq(integrations.id, req.params.id))
    return reply.status(204).send()
  })

  // POST /api/v1/apps/:appId/integrations/:id/test
  server.post<{ Params: { appId: string; id: string } }>('/apps/:appId/integrations/:id/test', async (req, reply) => {
    const [row] = await db
      .select()
      .from(integrations)
      .where(and(eq(integrations.id, req.params.id), eq(integrations.appId, req.params.appId)))

    if (!row) throw AppError.notFound('Integration not found')

    const creds = row.credentials as Record<string, unknown>
    const config = row.config as Record<string, unknown>

    // Credential structure validation
    const requiredFields = ['type', 'project_id', 'private_key', 'client_email', 'token_uri']
    const missing = requiredFields.filter((f) => !creds[f])

    if (missing.length > 0) {
      await db
        .update(integrations)
        .set({ status: 'error', lastError: `Missing credential fields: ${missing.join(', ')}`, updatedAt: new Date() })
        .where(eq(integrations.id, req.params.id))

      return reply.send({ ok: false, error: `Missing credential fields: ${missing.join(', ')}` })
    }

    if (!config.projectId || !config.subscriptionName) {
      await db
        .update(integrations)
        .set({ status: 'error', lastError: 'projectId and subscriptionName are required', updatedAt: new Date() })
        .where(eq(integrations.id, req.params.id))

      return reply.send({ ok: false, error: 'projectId and subscriptionName are required in config' })
    }

    try {
      const pubsub = new PubSub({
        projectId: config.projectId as string,
        credentials: creds,
      })
      const subscription = pubsub.subscription(config.subscriptionName as string)
      await subscription.getMetadata()

      await db
        .update(integrations)
        .set({ status: 'connected', lastError: null, updatedAt: new Date() })
        .where(eq(integrations.id, req.params.id))

      return reply.send({ ok: true, message: 'Pub/Sub bağlantısı başarılı.' })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      await db
        .update(integrations)
        .set({ status: 'error', lastError: msg, updatedAt: new Date() })
        .where(eq(integrations.id, req.params.id))

      return reply.send({ ok: false, error: msg })
    }
  })
}
