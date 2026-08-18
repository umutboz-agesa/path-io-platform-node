import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { eq, and } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { payloadTemplates, apps } from '../../db/postgres/schema'
import { AppError } from '../../shared/errors'

const createTemplateSchema = z.object({
  name: z.string().min(1).max(100),
  description: z.string().optional(),
  fieldSchema: z.record(z.unknown()).optional(),
  defaultData: z.record(z.unknown()).optional(),
  platforms: z.array(z.enum(['ios', 'android'])).optional(),
})

const updateTemplateSchema = createTemplateSchema.partial()

async function assertAppExists(appId: string) {
  const [app] = await db.select().from(apps).where(and(eq(apps.id, appId), eq(apps.isActive, true)))
  if (!app) throw AppError.notFound('App not found')
  return app
}

export async function templatesRoutes(server: FastifyInstance) {
  // POST /api/apps/:appId/payload-templates
  server.post<{ Params: { appId: string } }>('/apps/:appId/payload-templates', async (req, reply) => {
    await assertAppExists(req.params.appId)
    const body = createTemplateSchema.parse(req.body)

    const [template] = await db
      .insert(payloadTemplates)
      .values({
        appId: req.params.appId,
        name: body.name,
        description: body.description ?? null,
        fieldSchema: body.fieldSchema ?? {},
        defaultData: body.defaultData ?? {},
        platforms: body.platforms ?? [],
      })
      .returning()

    return reply.status(201).send(template)
  })

  // GET /api/apps/:appId/payload-templates
  server.get<{ Params: { appId: string } }>('/apps/:appId/payload-templates', async (req, reply) => {
    await assertAppExists(req.params.appId)

    const rows = await db
      .select()
      .from(payloadTemplates)
      .where(eq(payloadTemplates.appId, req.params.appId))

    return reply.send({ data: rows })
  })

  // GET /api/apps/:appId/payload-templates/:id
  server.get<{ Params: { appId: string; id: string } }>('/apps/:appId/payload-templates/:id', async (req, reply) => {
    const [template] = await db
      .select()
      .from(payloadTemplates)
      .where(and(eq(payloadTemplates.id, req.params.id), eq(payloadTemplates.appId, req.params.appId)))

    if (!template) throw AppError.notFound('Template not found')
    return reply.send(template)
  })

  // PATCH /api/apps/:appId/payload-templates/:id
  server.patch<{ Params: { appId: string; id: string } }>('/apps/:appId/payload-templates/:id', async (req, reply) => {
    const body = updateTemplateSchema.parse(req.body)

    const [existing] = await db
      .select()
      .from(payloadTemplates)
      .where(and(eq(payloadTemplates.id, req.params.id), eq(payloadTemplates.appId, req.params.appId)))

    if (!existing) throw AppError.notFound('Template not found')

    const [updated] = await db
      .update(payloadTemplates)
      .set({
        ...(body.name !== undefined && { name: body.name }),
        ...(body.description !== undefined && { description: body.description }),
        ...(body.fieldSchema !== undefined && { fieldSchema: body.fieldSchema }),
        ...(body.defaultData !== undefined && { defaultData: body.defaultData }),
        ...(body.platforms !== undefined && { platforms: body.platforms }),
        updatedAt: new Date(),
      })
      .where(eq(payloadTemplates.id, req.params.id))
      .returning()

    return reply.send(updated)
  })

  // DELETE /api/apps/:appId/payload-templates/:id
  server.delete<{ Params: { appId: string; id: string } }>('/apps/:appId/payload-templates/:id', async (req, reply) => {
    const [existing] = await db
      .select()
      .from(payloadTemplates)
      .where(and(eq(payloadTemplates.id, req.params.id), eq(payloadTemplates.appId, req.params.appId)))

    if (!existing) throw AppError.notFound('Template not found')

    await db.delete(payloadTemplates).where(eq(payloadTemplates.id, req.params.id))
    return reply.status(204).send()
  })
}
