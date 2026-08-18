import type { FastifyInstance } from 'fastify'
import { eq, and, desc, inArray } from 'drizzle-orm'
import { db } from '../../db/postgres/client'
import { gclQueries, gclQueryHits } from '../../db/postgres/schema'

export async function gclQueryRoutes(fastify: FastifyInstance) {
  // List
  fastify.get('/apps/:appId/gcl-queries', async (req, reply) => {
    const { appId } = req.params as { appId: string }
    const rows = await db
      .select()
      .from(gclQueries)
      .where(eq(gclQueries.appId, appId))
      .orderBy(desc(gclQueries.createdAt))
    return reply.send(rows)
  })

  // Create
  fastify.post('/apps/:appId/gcl-queries', async (req, reply) => {
    const { appId } = req.params as { appId: string }
    const body = req.body as { name: string; description?: string; expression: string; isActive?: boolean }
    const [row] = await db
      .insert(gclQueries)
      .values({ appId, name: body.name, description: body.description, expression: body.expression, isActive: body.isActive ?? true })
      .returning()
    return reply.code(201).send(row)
  })

  // Update
  fastify.put('/apps/:appId/gcl-queries/:id', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const body = req.body as Partial<{ name: string; description: string; expression: string; isActive: boolean }>
    const [row] = await db
      .update(gclQueries)
      .set({ ...body, updatedAt: new Date() })
      .where(and(eq(gclQueries.id, id), eq(gclQueries.appId, appId)))
      .returning()
    if (!row) return reply.code(404).send({ error: 'Not found' })
    return reply.send(row)
  })

  // Delete
  fastify.delete('/apps/:appId/gcl-queries/:id', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    await db.delete(gclQueries).where(and(eq(gclQueries.id, id), eq(gclQueries.appId, appId)))
    return reply.code(204).send()
  })

  // Hit history
  fastify.get('/apps/:appId/gcl-queries/:id/hits', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const { limit = '100' } = req.query as { limit?: string }
    const hits = await db
      .select()
      .from(gclQueryHits)
      .where(and(eq(gclQueryHits.queryId, id), eq(gclQueryHits.appId, appId)))
      .orderBy(desc(gclQueryHits.ts))
      .limit(Number(limit))
    return reply.send(hits)
  })

  // Delete hits (bulk)
  fastify.delete('/apps/:appId/gcl-queries/:id/hits', async (req, reply) => {
    const { appId, id } = req.params as { appId: string; id: string }
    const body = req.body as { ids?: string[] }
    if (body?.ids?.length) {
      await db
        .delete(gclQueryHits)
        .where(and(eq(gclQueryHits.queryId, id), eq(gclQueryHits.appId, appId), inArray(gclQueryHits.id, body.ids)))
    } else {
      await db
        .delete(gclQueryHits)
        .where(and(eq(gclQueryHits.queryId, id), eq(gclQueryHits.appId, appId)))
    }
    return reply.code(204).send()
  })
}
