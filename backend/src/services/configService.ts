import { eq, and } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { apps, screens } from '../db/postgres/schema'

export const configService = {
  async getAppByApiKey(apiKey: string) {
    const [app] = await db
      .select()
      .from(apps)
      .where(and(eq(apps.apiKey, apiKey), eq(apps.isActive, true)))

    return app ?? null
  },

  async getSdkConfig(appId: string) {
    const [app] = await db.select().from(apps).where(eq(apps.id, appId))
    if (!app) return {}

    return app.config as Record<string, unknown>
  },
}
