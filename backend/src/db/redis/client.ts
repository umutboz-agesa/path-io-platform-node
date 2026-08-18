import Redis from 'ioredis'
import { logger } from '../../shared/logger'

let instance: Redis | null = null

export function getRedis(): Redis {
  if (!instance) {
    instance = new Redis(process.env.REDIS_URL!, {
      lazyConnect: true,
      maxRetriesPerRequest: 3,
    })

    instance.on('error', (err) => logger.error({ err }, 'Redis error'))
    instance.on('connect', () => logger.info('Redis connected'))
  }
  return instance
}

// Creates a dedicated Redis connection. Use for workers that issue blocking commands
// (XREADGROUP BLOCK) so they don't stall the shared singleton connection.
export function createRedisClient(): Redis {
  const client = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: 3 })
  client.on('error', (err) => logger.error({ err }, 'Redis worker client error'))
  return client
}

export const redis = getRedis()

export async function connectRedis(): Promise<void> {
  await redis.connect()
}

export async function disconnectRedis(): Promise<void> {
  await redis.quit()
  instance = null
}
