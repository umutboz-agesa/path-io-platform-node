import { eq, and } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { devices } from '../db/postgres/schema'
import { FunnelTargetFilter } from '../shared/types/engine.types'

interface UpsertDeviceInput {
  appId: string
  deviceId: string
  platform: string
  osVersion: string
  appVersion: string
  model: string
}

export const deviceService = {
  async upsert(input: UpsertDeviceInput) {
    const [device] = await db
      .insert(devices)
      .values({
        appId: input.appId,
        deviceId: input.deviceId,
        platform: input.platform,
        osVersion: input.osVersion,
        appVersion: input.appVersion,
        model: input.model,
        lastSeen: new Date(),
      })
      .onConflictDoUpdate({
        target: [devices.appId, devices.deviceId],
        set: {
          platform: input.platform,
          osVersion: input.osVersion,
          appVersion: input.appVersion,
          model: input.model,
          lastSeen: new Date(),
        },
      })
      .returning()

    return device
  },

  async get(appId: string, deviceId: string) {
    const [device] = await db
      .select()
      .from(devices)
      .where(and(eq(devices.appId, appId), eq(devices.deviceId, deviceId)))

    return device ?? null
  },

  async updateLastSeen(appId: string, deviceId: string) {
    await db
      .update(devices)
      .set({ lastSeen: new Date() })
      .where(and(eq(devices.appId, appId), eq(devices.deviceId, deviceId)))
  },

  async listByFilter(appId: string, filter: FunnelTargetFilter) {
    const rows = await db.select().from(devices).where(eq(devices.appId, appId))

    return rows.filter((d) => {
      if (filter.platform && d.platform !== filter.platform) return false
      if (filter.osVersion) {
        const prefix = filter.osVersion.replace('*', '')
        if (!d.osVersion.startsWith(prefix)) return false
      }
      if (filter.appVersion) {
        const prefix = filter.appVersion.replace('*', '')
        if (!d.appVersion.startsWith(prefix)) return false
      }
      return true
    })
  },
}
