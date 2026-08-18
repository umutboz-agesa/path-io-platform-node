import Fastify from 'fastify'
import cors from '@fastify/cors'
import helmet from '@fastify/helmet'
import jwt from '@fastify/jwt'
import { ZodError } from 'zod'
import { AppError } from '../shared/errors'
import { logger } from '../shared/logger'
import { appsRoutes } from './routes/apps'
import { templatesRoutes } from './routes/templates'
import { insightsRoutes } from './routes/insights'
import { devicesRoutes } from './routes/devices'
import { funnelRoutes } from './routes/funnels'
import { screensRoutes } from './routes/screens'
import { deeplinkPageRoutes } from './routes/deeplinkPages'
import { integrationRoutes } from './routes/integrations'
import { gclQueryRoutes } from './routes/gclQueries'
import { membersRoutes } from './routes/members'

export async function buildServer() {
  const server = Fastify({ logger: false })

  server.setErrorHandler((err, _req, reply) => {
    if (err instanceof AppError || err.name === 'AppError') {
      const appErr = err as AppError
      return reply.status(appErr.statusCode).send({
        error: { code: appErr.code, message: appErr.message, details: appErr.details },
      })
    }

    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: err.errors },
      })
    }

    logger.error(err)
    return reply.status((err as { statusCode?: number }).statusCode ?? 500).send({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    })
  })

  await server.register(cors, { origin: true })
  await server.register(helmet)
  await server.register(jwt, { secret: process.env.JWT_SECRET! })

  await server.register(appsRoutes, { prefix: '/api/v1' })
  await server.register(templatesRoutes, { prefix: '/api/v1' })
  await server.register(insightsRoutes, { prefix: '/api/v1' })
  await server.register(devicesRoutes, { prefix: '/api/v1' })
  await server.register(funnelRoutes, { prefix: '/api/v1' })
  await server.register(screensRoutes, { prefix: '/api/v1' })
  await server.register(deeplinkPageRoutes, { prefix: '/api/v1' })
  await server.register(integrationRoutes, { prefix: '/api/v1' })
  await server.register(gclQueryRoutes, { prefix: '/api/v1' })
  await server.register(membersRoutes, { prefix: '/api/v1' })

  server.get('/api/version', async (_req, reply) => {
    reply.send({
      api: 'v1',
      backend: process.env.npm_package_version ?? '1.0.0',
      env: process.env.NODE_ENV ?? 'development',
    })
  })

  return server
}
