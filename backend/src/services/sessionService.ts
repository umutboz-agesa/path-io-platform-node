import { eq, and, desc, isNull } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { sessions } from '../db/postgres/schema'
import { tsdbPool } from '../db/timescale/client'

export interface SessionScreenSummary {
  screen_name: string
  views: number
  total_duration_ms: number
  first_seen: Date
  last_seen: Date
}

export const sessionService = {
  async upsert(params: {
    sessionId: string
    appId: string
    deviceId: string
    platform: string
    appVersion: string
    osVersion: string
    model: string
  }): Promise<void> {
    await db
      .insert(sessions)
      .values({
        id: params.sessionId,
        appId: params.appId,
        deviceId: params.deviceId,
        platform: params.platform,
        appVersion: params.appVersion,
        osVersion: params.osVersion,
        model: params.model,
      })
      .onConflictDoNothing()
  },

  async end(sessionId: string): Promise<void> {
    await db
      .update(sessions)
      .set({ endedAt: new Date() })
      // `eq(x, null)` SQL'de `ended_at = NULL` üretir ve ASLA doğru olmaz; koşul hiçbir satırı
      // eşleştirmediği için oturumlar hiç kapanmıyordu (344 oturumun 0'ında ended_at doluydu).
      // NULL kontrolü `isNull` ile yapılmalı.
      .where(and(eq(sessions.id, sessionId), isNull(sessions.endedAt)))
  },

  async getByDevice(appId: string, deviceId: string, limit = 20) {
    return db
      .select()
      .from(sessions)
      .where(and(eq(sessions.appId, appId), eq(sessions.deviceId, deviceId)))
      .orderBy(desc(sessions.startedAt))
      .limit(limit)
  },

  async getByApp(appId: string, limit = 50) {
    return db
      .select()
      .from(sessions)
      .where(eq(sessions.appId, appId))
      .orderBy(desc(sessions.startedAt))
      .limit(limit)
  },

  async getScreenTimeline(sessionId: string): Promise<SessionScreenSummary[]> {
    const result = await tsdbPool.query<SessionScreenSummary>(
      `SELECT
         screen_name,
         COUNT(*) FILTER (WHERE event_type = 'screen_view') AS views,
         COALESCE(SUM(duration_ms), 0)                      AS total_duration_ms,
         MIN(time)                                           AS first_seen,
         MAX(time)                                           AS last_seen
       FROM screen_events
       WHERE session_id = $1
       GROUP BY screen_name
       ORDER BY first_seen ASC`,
      [sessionId],
    )
    return result.rows
  },

  async getEventList(sessionId: string) {
    const result = await tsdbPool.query(
      `SELECT time, screen_name, event_type, duration_ms, platform, properties
       FROM screen_events
       WHERE session_id = $1
       ORDER BY time ASC`,
      [sessionId],
    )
    return result.rows
  },
}
