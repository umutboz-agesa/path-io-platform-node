import type { FastifyInstance } from 'fastify'
import { eq, and } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { appMembers } from '../../db/postgres/schema'

export async function membersRoutes(server: FastifyInstance) {
  // GET /api/apps/:appId/members
  // Opsiyonel ?screen= filtresi ile ekrana göre üye listesi
  server.get<{ Params: { appId: string }; Querystring: { screen?: string } }>(
    '/apps/:appId/members',
    async (req, reply) => {
      const { appId } = req.params
      const { screen } = req.query

      const rows = screen
        ? await db
            .select()
            .from(appMembers)
            .where(and(eq(appMembers.appId, appId), eq(appMembers.screen, screen)))
        : await db.select().from(appMembers).where(eq(appMembers.appId, appId))

      return reply.send({ data: rows })
    },
  )
}
