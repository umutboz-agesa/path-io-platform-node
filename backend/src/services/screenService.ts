import { eq, and, sql } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { redis } from '../db/redis/client'
import { screens } from '../db/postgres/schema'

const CACHE_TTL = 300 // 5 min

export const screenService = {
  async upsert(appId: string, rawName: string, platform: string): Promise<void> {
    await db
      .insert(screens)
      .values({
        appId,
        name: rawName,
        displayName: rawName,
        platform,
        firstSeenAt: new Date(),
        lastSeenAt: new Date(),
        eventCount: 1,
        metadata: {},
      })
      .onConflictDoUpdate({
        target: [screens.appId, screens.name, screens.platform],
        set: {
          lastSeenAt: new Date(),
          eventCount: sql`${screens.eventCount} + 1`,
        },
      })

    await redis.del(`screen_canonical:${appId}:${rawName}:${platform}`)
  },

  async list(appId: string) {
    return db
      .select()
      .from(screens)
      .where(eq(screens.appId, appId))
      .orderBy(screens.canonicalName, screens.name)
  },

  async updateCanonical(id: string, appId: string, canonicalName: string | null): Promise<void> {
    const [row] = await db
      .update(screens)
      .set({ canonicalName })
      .where(and(eq(screens.id, id), eq(screens.appId, appId)))
      .returning({ name: screens.name, platform: screens.platform })

    if (row) {
      await redis.del(`screen_canonical:${appId}:${row.name}:${row.platform}`)
    }
  },

  async delete(id: string, appId: string): Promise<void> {
    const [row] = await db
      .delete(screens)
      .where(and(eq(screens.id, id), eq(screens.appId, appId)))
      .returning({ name: screens.name, platform: screens.platform })

    if (row) {
      await redis.del(`screen_canonical:${appId}:${row.name}:${row.platform}`)
    }
  },

  // Used by funnelMatcher to resolve raw screen name → canonical name (with Redis cache)
  async getCanonical(appId: string, rawName: string, platform: string): Promise<string> {
    const cacheKey = `screen_canonical:${appId}:${rawName}:${platform}`
    const cached = await redis.get(cacheKey)
    if (cached) return cached

    const [row] = await db
      .select({ canonicalName: screens.canonicalName, displayName: screens.displayName })
      .from(screens)
      .where(and(eq(screens.appId, appId), eq(screens.name, rawName), eq(screens.platform, platform)))

    const canonical = row?.canonicalName ?? row?.displayName ?? rawName
    await redis.setex(cacheKey, CACHE_TTL, canonical)
    return canonical
  },
}
