import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { funnelService } from '../../services/funnelService'
import { AppError } from '../../shared/errors'
import { eq, and } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { apps } from '../../db/postgres/schema'
import { sdkConnManager } from '../../websocket/sdkConnectionManager'

const stepSchema = z.object({
  order: z.number().int().min(1),
  source: z.enum(['sdk', 'gcl']).default('sdk'),
  screen: z.string().optional(),
  matchType: z.enum(['exact', 'prefix', 'regex']).default('exact'),
  conditions: z
    .object({
      minDurationMs: z.number().int().positive().optional(),
      eventType: z.enum(['appeared', 'disappeared', 'dwell']).optional(),
      expression: z.string().optional(),
    })
    .optional(),
  gcl: z
    .object({
      expression: z.string().optional(),
      queryId: z.string().uuid().optional(),
      queryName: z.string().optional(),
    })
    .optional(),
  timeoutMs: z.number().int().positive().optional(),
})

const targetFilterSchema = z.object({
  platform: z.enum(['ios', 'android']).optional(),
  osVersion: z.string().optional(),
  appVersion: z.string().optional(),
  filterExpression: z.string().optional(),
  deviceIds: z.array(z.string()).optional(),
  allowedScreensOnPush: z.array(z.string()).optional(),
})

const createFunnelSchema = z.object({
  name: z.string().min(1).max(100),
  steps: z.array(stepSchema).min(1).max(20),
  globalTimeoutMs: z.number().int().min(60_000).max(86_400_000).default(1_800_000),
  targetFilter: targetFilterSchema.optional(),
  triggerMode: z.enum(['session_once', 'screen_visit']).default('session_once'),
  startsAt: z.string().datetime().optional().nullable(),
  expiresAt: z.string().datetime().optional().nullable(),
})

async function assertApp(appId: string) {
  const [app] = await db.select().from(apps).where(and(eq(apps.id, appId), eq(apps.isActive, true)))
  if (!app) throw AppError.notFound('App not found')
}

export async function funnelRoutes(server: FastifyInstance) {
  server.post<{ Params: { appId: string } }>('/apps/:appId/funnels', async (req, reply) => {
    await assertApp(req.params.appId)
    const body = createFunnelSchema.parse(req.body)

    const funnel = await funnelService.create({
      appId: req.params.appId,
      name: body.name,
      steps: body.steps,
      globalTimeoutMs: body.globalTimeoutMs,
      targetFilter: body.targetFilter,
      triggerMode: body.triggerMode,
      startsAt: body.startsAt ?? undefined,
      expiresAt: body.expiresAt ?? undefined,
    })

    return reply.status(201).send(funnel)
  })

  server.get<{ Params: { appId: string } }>('/apps/:appId/funnels', async (req, reply) => {
    await assertApp(req.params.appId)
    const list = await funnelService.list(req.params.appId)
    return reply.send({ data: list })
  })

  server.patch<{ Params: { appId: string; id: string } }>('/apps/:appId/funnels/:id', async (req, reply) => {
    await assertApp(req.params.appId)
    const body = createFunnelSchema.partial().parse(req.body)

    const updated = await funnelService.update(req.params.id, req.params.appId, {
      name: body.name,
      steps: body.steps,
      globalTimeoutMs: body.globalTimeoutMs,
      targetFilter: body.targetFilter,
      triggerMode: body.triggerMode,
      startsAt: body.startsAt,
      expiresAt: body.expiresAt,
    })

    if (!updated) throw AppError.notFound('Funnel not found')
    return reply.send(updated)
  })

  server.patch<{ Params: { appId: string; id: string } }>('/apps/:appId/funnels/:id/toggle', async (req, reply) => {
    await assertApp(req.params.appId)
    const body = z.object({ isActive: z.boolean() }).parse(req.body)

    const updated = await funnelService.update(req.params.id, req.params.appId, {
      isActive: body.isActive,
    })

    if (!updated) throw AppError.notFound('Funnel not found')
    return reply.send(updated)
  })

  server.delete<{ Params: { appId: string; id: string } }>('/apps/:appId/funnels/:id', async (req, reply) => {
    await assertApp(req.params.appId)
    await funnelService.delete(req.params.id, req.params.appId)
    return reply.status(204).send()
  })

  // POST /apps/:appId/funnels/:id/restart — Redis state + delivery history temizle, bağlı cihazları bildir
  server.post<{ Params: { appId: string; id: string } }>('/apps/:appId/funnels/:id/restart', async (req, reply) => {
    await assertApp(req.params.appId)
    const insightIds = await funnelService.restart(req.params.id, req.params.appId)

    // Notify all currently connected devices to clear their local opt-out cache
    if (insightIds.length > 0) {
      const deviceIds = sdkConnManager.getConnectedDeviceIds(req.params.appId)
      for (const deviceId of deviceIds) {
        const conn = sdkConnManager.getConnection(deviceId)
        if (conn?.ws.readyState === 1) {
          try {
            conn.ws.send(JSON.stringify({ type: 'force_clear_optout', insight_ids: insightIds }))
          } catch { /* non-fatal */ }
        }
      }
    }

    return reply.send({ success: true, notified: sdkConnManager.getConnectedDeviceIds(req.params.appId).length })
  })

  // GET /apps/:appId/funnels/:id/history/devices — per-device aggregated summary
  server.get<{ Params: { appId: string; id: string } }>(
    '/apps/:appId/funnels/:id/history/devices',
    async (req, reply) => {
      await assertApp(req.params.appId)
      const result = await funnelService.getDeviceSummary(req.params.id, req.params.appId)
      return reply.send({ data: result })
    },
  )

  // GET /apps/:appId/funnels/:id/history — funnel delivery history (paginated + filtered)
  server.get<{ Params: { appId: string; id: string }; Querystring: Record<string, string> }>(
    '/apps/:appId/funnels/:id/history',
    async (req, reply) => {
      await assertApp(req.params.appId)
      const q = req.query
      const result = await funnelService.getHistory(req.params.id, req.params.appId, {
        limit:      Math.min(Number(q.limit ?? 100), 200),
        offset:     Number(q.offset ?? 0),
        status:     q.status || undefined,
        userAction: q.userAction || undefined,
        deviceId:   q.deviceId || undefined,
      })
      return reply.send(result)
    },
  )
}
