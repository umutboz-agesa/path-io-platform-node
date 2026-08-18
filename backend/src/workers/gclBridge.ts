import { PubSub, Message } from '@google-cloud/pubsub'
import { eq, and } from 'drizzle-orm'
import { db } from '../db/postgres/client'
import { integrations, gclQueries, gclQueryHits } from '../db/postgres/schema'
import { redis } from '../db/redis/client'
import { logger } from '../shared/logger'
import { evaluateFilterExpression, flattenJson } from './filterEvaluator'

interface GclConfig {
  projectId: string
  subscriptionName: string
}

interface GclCredentials {
  type: string
  project_id: string
  private_key: string
  client_email: string
  [key: string]: unknown
}

// Minimal routing fields + full jsonPayload stored as JSON string in Redis stream.
// Expression evaluation flattens raw_payload on-the-fly — no manual field mapping needed.
interface GclNormalizedEvent {
  type:        string  // always 'gcl_event'
  device_id:   string
  app_id:      string
  ts:          string  // epoch ms
  severity:    string
  raw_payload: string  // JSON.stringify(jsonPayload)
}

function normalize(raw: Record<string, unknown>, appId: string): GclNormalizedEvent | null {
  const payload = raw.jsonPayload as Record<string, unknown> | undefined
  if (!payload) return null

  const data     = (payload.data ?? {}) as Record<string, unknown>
  const deviceId = (data.deviceId ?? '') as string
  if (!deviceId) return null

  const ts = raw.timestamp
    ? String(new Date(raw.timestamp as string).getTime())
    : String(Date.now())

  return {
    type:        'gcl_event',
    device_id:   deviceId,
    app_id:      appId,
    ts,
    severity:    String(raw.severity ?? ''),
    raw_payload: JSON.stringify(payload),
  }
}

// Simple 30s cache: appId → query list
const queryCache = new Map<string, { rows: { id: string; expression: string }[]; at: number }>()

async function getActiveQueries(appId: string) {
  const cached = queryCache.get(appId)
  if (cached && Date.now() - cached.at < 30_000) return cached.rows
  const rows = await db
    .select({ id: gclQueries.id, expression: gclQueries.expression })
    .from(gclQueries)
    .where(and(eq(gclQueries.appId, appId), eq(gclQueries.isActive, true)))
  queryCache.set(appId, { rows, at: Date.now() })
  return rows
}

// Build expression context from the event.
// Flattens the full jsonPayload with dot-notation → any field is queryable automatically.
// Also adds `severity` (lives outside jsonPayload in the GCL envelope).
function gclEventCtx(event: GclNormalizedEvent): Record<string, string> {
  const payload = JSON.parse(event.raw_payload) as Record<string, unknown>
  return {
    severity: event.severity,
    // short paths:  data.payload.content, source.platform, category …
    ...flattenJson(payload),
    // full GCL Log Explorer paths: jsonPayload.data.payload.content …
    ...flattenJson({ jsonPayload: payload }),
  }
}

async function handleMessage(message: Message, appId: string): Promise<void> {
  const bridgeReceivedAt = Date.now()
  try {
    const raw = JSON.parse(message.data.toString()) as Record<string, unknown>
    const event = normalize(raw, appId)

    if (!event) {
      message.ack()
      return
    }

    const logTs = Number(event.ts)
    const pubsubDelayMs = bridgeReceivedAt - logTs
    logger.info({ appId, deviceId: event.device_id, logTs, bridgeReceivedAt, pubsubDelayMs }, 'GCL event received from Pub/Sub')

    const streamKey = `ext_events:${appId}`
    await redis.xadd(streamKey, '*', ...(Object.entries(event).flat()))
    // Ack immediately after stream write — query hit recording is non-critical
    // and must not block ack (pool exhaustion would cause Pub/Sub redelivery storm)
    message.ack()

    recordQueryHits(appId, event, raw).catch((err) =>
      logger.error({ err, appId, deviceId: event.device_id }, 'gclBridge: query hit recording failed'),
    )
  } catch (err) {
    logger.error({ err }, 'gclBridge: message handling failed, nacking')
    message.nack()
  }
}

async function recordQueryHits(
  appId: string,
  event: GclNormalizedEvent,
  raw: Record<string, unknown>,
): Promise<void> {
  const queries = await getActiveQueries(appId)
  const ctx = gclEventCtx(event)
  const ts  = new Date(Number(event.ts))
  const hits = queries.filter((q) => evaluateFilterExpression(q.expression, ctx))
  if (hits.length === 0) return

  const fullPayload: Record<string, unknown> = {
    severity: raw.severity,
    timestamp: raw.timestamp,
    ...(raw.jsonPayload as Record<string, unknown> ?? {}),
  }
  await db.insert(gclQueryHits).values(
    hits.map((q) => ({
      queryId:   q.id,
      appId,
      deviceId:  event.device_id,
      ts,
      eventData: fullPayload,
    })),
  )
  logger.debug({ appId, deviceId: event.device_id, hits: hits.length }, 'GCL query hits recorded')
}

async function startIntegration(
  appId: string,
  config: GclConfig,
  credentials: GclCredentials,
): Promise<() => void> {
  const pubsub = new PubSub({
    projectId: config.projectId,
    credentials,
  })

  const subscription = pubsub.subscription(config.subscriptionName, {
    flowControl: { maxMessages: 50 },
  })

  subscription.on('message', (msg: Message) => handleMessage(msg, appId))

  subscription.on('error', (err: Error) => {
    logger.error({ err, appId }, 'gclBridge: subscription error')
  })

  logger.info({ appId, subscription: config.subscriptionName }, 'gclBridge: subscription started')

  // Update status → connected
  await db
    .update(integrations)
    .set({ status: 'connected', lastError: null, updatedAt: new Date() })
    .where(eq(integrations.appId, appId))

  return () => subscription.close()
}

export async function startGclBridge(): Promise<void> {
  const activeIntegrations = await db
    .select()
    .from(integrations)
    .where(eq(integrations.isActive, true))

  if (activeIntegrations.length === 0) {
    logger.info('gclBridge: no active integrations, skipping')
    return
  }

  for (const integration of activeIntegrations) {
    const config = integration.config as GclConfig
    const credentials = integration.credentials as GclCredentials

    if (!config?.projectId || !config?.subscriptionName || !credentials?.private_key) {
      logger.warn({ appId: integration.appId }, 'gclBridge: integration missing config/credentials, skipping')
      await db
        .update(integrations)
        .set({ status: 'error', lastError: 'Missing projectId, subscriptionName or credentials', updatedAt: new Date() })
        .where(eq(integrations.id, integration.id))
      continue
    }

    try {
      await startIntegration(integration.appId, config, credentials)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      logger.error({ err, appId: integration.appId }, 'gclBridge: failed to start integration')
      await db
        .update(integrations)
        .set({ status: 'error', lastError: msg, updatedAt: new Date() })
        .where(eq(integrations.id, integration.id))
    }
  }
}
