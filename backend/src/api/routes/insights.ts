import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { eq, and, desc } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { insights, apps, payloadTemplates, insightDeliveries } from '../../db/postgres/schema'
import { AppError } from '../../shared/errors'
import { pushService } from '../../services/pushService'
import { insightEngine } from '../../services/insightEngine'

const targetSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }),
  z.object({ type: z.literal('platform'), platform: z.enum(['ios', 'android']) }),
  z.object({ type: z.literal('device'), device_id: z.string() }),
  z.object({ type: z.literal('devices'), device_ids: z.array(z.string()).min(1) }),
])

const displaySchema = z.object({
  style: z.enum(['banner', 'modal', 'toast']),
  duration_ms: z.number().int().positive().optional(),
}).optional()

const actionSchema = z.object({
  type: z.enum(['deeplink', 'url', 'dismiss', 'redirect', 'return_to', 'set_value']),
  url: z.string().optional(),
  page: z.number().int().optional(),
  screen: z.string().optional(),
  member_key: z.string().optional(),
  suggested_value: z.string().optional(),
  params: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
}).optional()

const createInsightSchema = z.object({
  title: z.string().min(1).max(200),
  body: z.string().optional(),
  display: displaySchema,
  action: actionSchema,
  target: targetSchema.optional(),
  targetScreens: z.array(z.string()).optional(),
  gclDataStep: z.number().int().positive().optional(),
  data: z.record(z.unknown()).optional(),
  templateId: z.string().uuid().optional(),
  funnelId: z.string().uuid().optional(),
  frequency: z.object({
    maxPerDevice: z.number().int().min(1).default(1),
    windowHours: z.number().min(0).default(0),
  }).optional(),
  scheduledAt: z.string().datetime().optional(),
  status: z.enum(['draft', 'active', 'paused', 'archived']).optional(),
})

const updateInsightSchema = createInsightSchema.partial()

const dataPushSchema = z.object({
  event: z.string().min(1),
  data: z.record(z.unknown()),
  target: targetSchema.optional(),
})

async function assertAppExists(appId: string) {
  const [app] = await db.select().from(apps).where(and(eq(apps.id, appId), eq(apps.isActive, true)))
  if (!app) throw AppError.notFound('App not found')
  return app
}

export async function insightsRoutes(server: FastifyInstance) {
  // POST /api/apps/:appId/insights
  server.post<{ Params: { appId: string } }>('/apps/:appId/insights', async (req, reply) => {
    await assertAppExists(req.params.appId)
    const body = createInsightSchema.parse(req.body)

    // Merge template defaultData if templateId provided
    let mergedData = body.data ?? {}
    if (body.templateId) {
      const [template] = await db
        .select()
        .from(payloadTemplates)
        .where(and(eq(payloadTemplates.id, body.templateId), eq(payloadTemplates.appId, req.params.appId)))
      if (!template) throw AppError.notFound('Template not found')
      mergedData = { ...(template.defaultData as object), ...mergedData }
    }

    const [insight] = await db
      .insert(insights)
      .values({
        appId: req.params.appId,
        funnelId: body.funnelId ?? null,
        templateId: body.templateId ?? null,
        title: body.title,
        body: body.body ?? '',
        display: body.display ?? {},
        action: body.action ?? {},
        target: body.target ?? { type: 'all' },
        data: mergedData,
        targetScreens: body.targetScreens ?? [],
        gclDataStep: body.gclDataStep ?? null,
        frequency: body.frequency ?? { maxPerDevice: 1, windowHours: 0 },
        scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null,
        status: body.status ?? 'draft',
      })
      .returning()

    return reply.status(201).send(insight)
  })

  // GET /api/apps/:appId/insights
  server.get<{ Params: { appId: string } }>('/apps/:appId/insights', async (req, reply) => {
    await assertAppExists(req.params.appId)

    const rows = await db
      .select()
      .from(insights)
      .where(eq(insights.appId, req.params.appId))
      .orderBy(desc(insights.createdAt))

    return reply.send({ data: rows })
  })

  // GET /api/apps/:appId/insights/:id
  server.get<{ Params: { appId: string; id: string } }>('/apps/:appId/insights/:id', async (req, reply) => {
    const [insight] = await db
      .select()
      .from(insights)
      .where(and(eq(insights.id, req.params.id), eq(insights.appId, req.params.appId)))

    if (!insight) throw AppError.notFound('Insight not found')
    return reply.send(insight)
  })

  // PATCH /api/apps/:appId/insights/:id
  server.patch<{ Params: { appId: string; id: string } }>('/apps/:appId/insights/:id', async (req, reply) => {
    const body = updateInsightSchema.parse(req.body)

    const [existing] = await db
      .select()
      .from(insights)
      .where(and(eq(insights.id, req.params.id), eq(insights.appId, req.params.appId)))

    if (!existing) throw AppError.notFound('Insight not found')
    if (existing.status === 'sent') throw AppError.badRequest('Cannot edit a sent insight')

    const [updated] = await db
      .update(insights)
      .set({
        ...(body.title !== undefined && { title: body.title }),
        ...(body.body !== undefined && { body: body.body }),
        ...(body.display !== undefined && { display: body.display ?? {} }),
        ...(body.action !== undefined && { action: body.action ?? {} }),
        ...(body.target !== undefined && { target: body.target }),
        ...(body.data !== undefined && { data: body.data }),
        ...(body.targetScreens !== undefined && { targetScreens: body.targetScreens ?? [] }),
        ...(body.gclDataStep !== undefined && { gclDataStep: body.gclDataStep ?? null }),
        ...(body.funnelId !== undefined && { funnelId: body.funnelId ?? null }),
        ...(body.templateId !== undefined && { templateId: body.templateId }),
        ...(body.frequency !== undefined && { frequency: body.frequency }),
        ...(body.status !== undefined && { status: body.status }),
        ...(body.scheduledAt !== undefined && { scheduledAt: body.scheduledAt ? new Date(body.scheduledAt) : null }),
      })
      .where(eq(insights.id, req.params.id))
      .returning()

    return reply.send(updated)
  })

  // DELETE /api/apps/:appId/insights/:id
  server.delete<{ Params: { appId: string; id: string } }>('/apps/:appId/insights/:id', async (req, reply) => {
    const [existing] = await db
      .select()
      .from(insights)
      .where(and(eq(insights.id, req.params.id), eq(insights.appId, req.params.appId)))

    if (!existing) throw AppError.notFound('Insight not found')

    await db.delete(insights).where(eq(insights.id, req.params.id))
    return reply.status(204).send()
  })

  // POST /api/apps/:appId/insights/:id/send — manuel operatör push
  server.post<{ Params: { appId: string; id: string } }>('/apps/:appId/insights/:id/send', async (req, reply) => {
    const body = z.object({ target: targetSchema.optional() }).optional().parse(req.body)
    const target = body?.target ?? { type: 'all' as const }
    const result = await insightEngine.sendManual({
      insightId: req.params.id,
      appId: req.params.appId,
      target,
    })
    return reply.send({ success: true, ...result })
  })

  // GET /api/apps/:appId/insights/:id/deliveries
  server.get<{ Params: { appId: string; id: string } }>('/apps/:appId/insights/:id/deliveries', async (req, reply) => {
    const rows = await db
      .select()
      .from(insightDeliveries)
      .where(and(eq(insightDeliveries.insightId, req.params.id), eq(insightDeliveries.appId, req.params.appId)))
    return reply.send({ data: rows })
  })

  // POST /api/apps/:appId/data-push  — anlık/hedefli data push (insight kaydetmeden)
  server.post<{ Params: { appId: string } }>('/apps/:appId/data-push', async (req, reply) => {
    await assertAppExists(req.params.appId)
    const body = dataPushSchema.parse(req.body)
    const result = await pushService.sendDataPush(req.params.appId, body.event, body.data, body.target)
    return reply.send({ success: true, ...result })
  })
}
