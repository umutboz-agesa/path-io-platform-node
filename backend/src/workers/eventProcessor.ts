import { createRedisClient } from '../db/redis/client'
import { eventService } from '../services/eventService'
import { logger } from '../shared/logger'

const CONSUMER_GROUP = 'event-processors'
const CONSUMER_NAME = 'worker-main'
const BLOCK_MS = 2000

export async function startEventProcessor(appIds: string[]): Promise<void> {
  // Dedicated connection: XREADGROUP BLOCK 2000 holds TCP for up to 2s —
  // must not stall the shared redis singleton used by other services.
  const rStream = createRedisClient()

  for (const appId of appIds) {
    const key = `events:${appId}`
    try {
      await rStream.xgroup('CREATE', key, CONSUMER_GROUP, '0', 'MKSTREAM')
    } catch (err: unknown) {
      if (!(err as Error).message.includes('BUSYGROUP')) throw err
    }
    // Claim orphaned pending messages and remove stale consumers
    try {
      await rStream.xautoclaim(key, CONSUMER_GROUP, CONSUMER_NAME, 1, '0-0')
      const consumers = (await rStream.xinfo('CONSUMERS', key, CONSUMER_GROUP)) as unknown[]
      for (const c of consumers) {
        const arr = c as string[]
        const obj: Record<string, string> = {}
        for (let i = 0; i < arr.length; i += 2) obj[arr[i]] = arr[i + 1]
        if (obj.name !== CONSUMER_NAME) {
          await rStream.xgroup('DELCONSUMER', key, CONSUMER_GROUP, obj.name)
          logger.info({ consumer: obj.name }, 'Removed stale event-processor consumer')
        }
      }
    } catch (err) {
      logger.warn({ err }, 'Stale consumer cleanup failed (non-fatal)')
    }
  }

  logger.info({ appIds }, 'Event processor started')

  const streamKeys = appIds.map((id) => `events:${id}`)
  const groupIds = appIds.map(() => '>')

  while (true) {
    try {
      const results = (await rStream.xreadgroup(
        'GROUP', CONSUMER_GROUP, CONSUMER_NAME,
        'COUNT', '50',
        'BLOCK', String(BLOCK_MS),
        'STREAMS', ...streamKeys, ...groupIds,
      )) as Array<[string, Array<[string, string[]]>]> | null

      if (!results) continue

      for (const [streamKey, messages] of results) {
        const appId = streamKey.split(':')[1]

        for (const [msgId, fields] of messages) {
          try {
            await processEvent(appId, fields)
            await rStream.xack(streamKey, CONSUMER_GROUP, msgId)
          } catch (err) {
            logger.error({ err, appId, msgId }, 'Failed to process event')
          }
        }
      }
    } catch (err) {
      logger.error({ err }, 'Event processor loop error')
      await sleep(1000)
    }
  }
}

async function processEvent(appId: string, fields: string[]): Promise<void> {
  const data: Record<string, string> = {}
  for (let i = 0; i < fields.length; i += 2) {
    data[fields[i]] = fields[i + 1]
  }

  await eventService.process({
    appId,
    deviceId:   data.device_id,
    sessionId:  data.session_id || undefined,
    screenName: data.screen,
    eventType:  data.event,
    ts:         new Date(Number(data.ts)),
    durationMs: Number(data.duration) || undefined,
    platform:   data.platform || undefined,
    properties: JSON.parse(data.props || '{}') as Record<string, unknown>,
  })
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
