import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { db } from '../../db/postgres/client'
import { deeplinkPages } from '../../db/postgres/schema'
import { eq, and } from 'drizzle-orm'
import { AppError } from '../../shared/errors'

const paramFieldSchema = z.object({
  key:          z.string().min(1),
  type:         z.enum(['string', 'number', 'boolean']),
  required:     z.boolean().default(false),
  label:        z.string().min(1),
  defaultValue: z.union([z.string(), z.number(), z.boolean()]).optional(),
})

const createSchema = z.object({
  name:        z.string().min(1).max(80),
  description: z.string().optional(),
  pageCode:    z.number().int().min(1),
  platform:    z.enum(['ios', 'android']).default('ios'),
  paramSchema: z.array(paramFieldSchema).default([]),
  isActive:    z.boolean().default(true),
})

export async function deeplinkPageRoutes(server: FastifyInstance) {

  // GET /apps/:appId/deeplink-pages
  server.get<{ Params: { appId: string } }>(
    '/apps/:appId/deeplink-pages',
    async (req, reply) => {
      const rows = await db
        .select()
        .from(deeplinkPages)
        .where(and(eq(deeplinkPages.appId, req.params.appId), eq(deeplinkPages.isActive, true)))
        .orderBy(deeplinkPages.pageCode)
      return reply.send({ data: rows })
    },
  )

  // POST /apps/:appId/deeplink-pages
  server.post<{ Params: { appId: string } }>(
    '/apps/:appId/deeplink-pages',
    async (req, reply) => {
      const body = createSchema.parse(req.body)
      const [row] = await db
        .insert(deeplinkPages)
        .values({ appId: req.params.appId, ...body })
        .returning()
      return reply.status(201).send(row)
    },
  )

  // PATCH /apps/:appId/deeplink-pages/:id
  server.patch<{ Params: { appId: string; id: string } }>(
    '/apps/:appId/deeplink-pages/:id',
    async (req, reply) => {
      const body = createSchema.partial().parse(req.body)
      const [row] = await db
        .update(deeplinkPages)
        .set({ ...body, updatedAt: new Date() })
        .where(and(eq(deeplinkPages.id, req.params.id), eq(deeplinkPages.appId, req.params.appId)))
        .returning()
      if (!row) throw AppError.notFound('Deeplink page not found')
      return reply.send(row)
    },
  )

  // DELETE /apps/:appId/deeplink-pages/:id
  server.delete<{ Params: { appId: string; id: string } }>(
    '/apps/:appId/deeplink-pages/:id',
    async (req, reply) => {
      await db
        .delete(deeplinkPages)
        .where(and(eq(deeplinkPages.id, req.params.id), eq(deeplinkPages.appId, req.params.appId)))
      return reply.status(204).send()
    },
  )
}
