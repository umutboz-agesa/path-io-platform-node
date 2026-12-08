import type { FastifyInstance } from 'fastify'
import { eq, and, desc } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { tsdbPool } from '../../db/timescale/client'
import { apps, devices, sessions } from '../../db/postgres/schema'
import { AppError } from '../../shared/errors'
import { sessionService } from '../../services/sessionService'

async function assertAppExists(appId: string) {
  const [app] = await db.select().from(apps).where(and(eq(apps.id, appId), eq(apps.isActive, true)))
  if (!app) throw AppError.notFound('App not found')
  return app
}

export async function devicesRoutes(server: FastifyInstance) {
  // GET /api/apps/:appId/activity — activity log (recent screen events with metadata)
  server.get<{ Params: { appId: string }; Querystring: { limit?: string; offset?: string; deviceId?: string } }>(
    '/apps/:appId/activity',
    async (req, reply) => {
      await assertAppExists(req.params.appId)
      const limit    = Math.min(Number(req.query.limit ?? 100), 500)
      const offset   = Number(req.query.offset ?? 0)
      const deviceId = req.query.deviceId

      if (deviceId) {
        // Per-device: top 100 events for a specific device
        const { rows } = await tsdbPool.query(
          `SELECT
             se.time, se.device_id, se.session_id, se.screen_name,
             se.event_type, se.duration_ms, se.platform, se.properties,
             s.model, s.os_version, s.app_version, ident.analytics_user_id
           FROM screen_events se
           LEFT JOIN sessions s ON s.id = se.session_id
           LEFT JOIN LATERAL (
             SELECT di.analytics_user_id
             FROM device_identities di
             WHERE di.app_id = se.app_id AND di.device_id = se.device_id
               AND di.analytics_user_id IS NOT NULL
             ORDER BY di.last_seen DESC
             LIMIT 1
           ) ident ON true
           WHERE se.app_id = $1 AND se.device_id = $2
           ORDER BY se.time DESC
           LIMIT $3 OFFSET $4`,
          [req.params.appId, deviceId, limit, offset],
        )
        return reply.send({ data: rows, meta: { limit, offset } })
      }

      // Default: last event per device
      const { rows } = await tsdbPool.query(
        `SELECT DISTINCT ON (se.device_id)
           se.time, se.device_id, se.session_id, se.screen_name,
           se.event_type, se.duration_ms, se.platform, se.properties,
           s.model, s.os_version, s.app_version, ident.analytics_user_id
         FROM screen_events se
         LEFT JOIN sessions s ON s.id = se.session_id
         -- Cihazın GA kimliği. N:N olduğu için LIMIT 1 ile EN TAZE eşleşme seçilir:
         -- "bu cihazı en son kim kullandı" sorusunun cevabı.
         LEFT JOIN LATERAL (
           SELECT di.analytics_user_id
           FROM device_identities di
           WHERE di.app_id = se.app_id AND di.device_id = se.device_id
             AND di.analytics_user_id IS NOT NULL
           ORDER BY di.last_seen DESC
           LIMIT 1
         ) ident ON true
         WHERE se.app_id = $1
         ORDER BY se.device_id, se.time DESC`,
        [req.params.appId],
      )

      return reply.send({ data: rows, meta: { limit, offset } })
    },
  )

  // GET /api/apps/:appId/devices
  server.get<{ Params: { appId: string } }>('/apps/:appId/devices', async (req, reply) => {
    await assertAppExists(req.params.appId)

    const rows = await db
      .select()
      .from(devices)
      .where(eq(devices.appId, req.params.appId))
      .orderBy(desc(devices.lastSeen))

    return reply.send({ data: rows })
  })

  // GET /api/apps/:appId/devices/:deviceId/sessions
  server.get<{ Params: { appId: string; deviceId: string } }>('/apps/:appId/devices/:deviceId/sessions', async (req, reply) => {
    await assertAppExists(req.params.appId)

    const rows = await sessionService.getByDevice(req.params.appId, req.params.deviceId)
    return reply.send({ data: rows })
  })

  // GET /api/apps/:appId/sessions — tüm app session'ları
  server.get<{ Params: { appId: string } }>('/apps/:appId/sessions', async (req, reply) => {
    await assertAppExists(req.params.appId)
    const rows = await sessionService.getByApp(req.params.appId)
    return reply.send({ data: rows })
  })

  // GET /api/apps/:appId/sessions/:sessionId — session detay: ekran özeti
  server.get<{ Params: { appId: string; sessionId: string } }>('/apps/:appId/sessions/:sessionId', async (req, reply) => {
    const [session] = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, req.params.sessionId), eq(sessions.appId, req.params.appId)))

    if (!session) throw AppError.notFound('Session not found')

    const [screenSummary, eventList] = await Promise.all([
      sessionService.getScreenTimeline(req.params.sessionId),
      sessionService.getEventList(req.params.sessionId),
    ])

    return reply.send({ session, screenSummary, eventList })
  })
}
