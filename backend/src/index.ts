import 'dotenv/config'
import { buildServer } from './api/server'
import { logger } from './shared/logger'
import { db } from './db/postgres/client'
import { redis } from './db/redis/client'
import { createWsServer, startHeartbeat } from './websocket/wsServer'
import { startEventProcessor } from './workers/eventProcessor'
import { startFunnelMatcher, startGclMatcher } from './workers/funnelMatcher'
import { startGclBridge } from './workers/gclBridge'
import { appService } from './services/appService'

async function main() {
  const server = await buildServer()

  try {
    await server.listen({ port: Number(process.env.PORT) || 3000, host: '0.0.0.0' })
    logger.info(`HTTP server running on port ${process.env.PORT || 3000}`)
  } catch (err) {
    logger.error(err)
    process.exit(1)
  }

  const wss = createWsServer()
  startHeartbeat(wss)

  const activeApps = await appService.listActive()
  const appIds = activeApps.map((a) => a.id)

  if (appIds.length > 0) {
    startEventProcessor(appIds).catch((err) => {
      logger.error({ err }, 'Event processor crashed')
    })
    startFunnelMatcher(appIds).catch((err) => {
      logger.error({ err }, 'Funnel matcher crashed')
    })
    startGclMatcher(appIds).catch((err) => {
      logger.error({ err }, 'GCL matcher crashed')
    })
  }

  startGclBridge().catch((err) => {
    logger.error({ err }, 'GCL Bridge crashed')
  })

  const shutdown = async () => {
    wss.close()
    await server.close()
    await (db as unknown as { $client: { end: () => Promise<void> } }).$client.end()
    await redis.quit()
    process.exit(0)
  }

  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main()
