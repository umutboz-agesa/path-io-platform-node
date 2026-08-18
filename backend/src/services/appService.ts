import { eq } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { apps } from '../db/postgres/schema'

export const appService = {
  async listActive() {
    return db.select().from(apps).where(eq(apps.isActive, true))
  },
}
