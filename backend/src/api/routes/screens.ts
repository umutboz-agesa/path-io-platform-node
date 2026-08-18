import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { screenService } from '../../services/screenService'
import { AppError } from '../../shared/errors'

const updateSchema = z.object({
  canonicalName: z.string().min(1).max(100).nullable(),
})

export async function screensRoutes(server: FastifyInstance) {
  // GET /api/apps/:appId/screens
  server.get('/apps/:appId/screens', async (req) => {
    const { appId } = req.params as { appId: string }
    const rows = await screenService.list(appId)

    // Group by canonicalName (or name if not set)
    const groups: Record<string, typeof rows> = {}
    for (const row of rows) {
      const key = row.canonicalName ?? row.displayName
      if (!groups[key]) groups[key] = []
      groups[key].push(row)
    }

    return {
      screens: rows,
      groups: Object.entries(groups).map(([canonicalName, members]) => ({
        canonicalName,
        platforms: [...new Set(members.map((m) => m.platform).filter(Boolean))],
        totalEvents: members.reduce((s, m) => s + m.eventCount, 0),
        lastSeenAt: members.map((m) => m.lastSeenAt).sort().at(-1),
        members,
      })),
    }
  })

  // PATCH /api/apps/:appId/screens/:id  — rename or group
  server.patch('/apps/:appId/screens/:id', async (req) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const body = updateSchema.parse(req.body)
    await screenService.updateCanonical(id, appId, body.canonicalName)
    return { ok: true }
  })

  // DELETE /api/apps/:appId/screens/:id
  server.delete('/apps/:appId/screens/:id', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    await screenService.delete(id, appId)
    return reply.status(204).send()
  })
}
