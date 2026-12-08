import {
  pgTable,
  uuid,
  text,
  boolean,
  jsonb,
  integer,
  timestamp,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core'
import { relations, sql } from 'drizzle-orm'

export const apps = pgTable('apps', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  apiKey: text('api_key').notNull().unique(),
  bundleIds: jsonb('bundle_ids').$type<{ ios?: string; android?: string }>().notNull().default(sql`'{}'::jsonb`),
  platforms: text('platforms').array().notNull().default(sql`'{}'::text[]`),
  config: jsonb('config').notNull().default({}),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const screens = pgTable(
  'screens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
    parentId: uuid('parent_id'),
    name: text('name').notNull(),
    displayName: text('display_name').notNull(),
    platform: text('platform').notNull().default(''),
    canonicalName: text('canonical_name'),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    eventCount: integer('event_count').notNull().default(0),
    metadata: jsonb('metadata').notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    appNamePlatformUniq: uniqueIndex('screens_app_name_platform_uniq').on(table.appId, table.name, table.platform),
  }),
)

export const devices = pgTable(
  'devices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    platform: text('platform').notNull(),
    osVersion: text('os_version').notNull(),
    appVersion: text('app_version').notNull(),
    model: text('model').notNull(),
    lastSeen: timestamp('last_seen', { withTimezone: true }).notNull().defaultNow(),
    metadata: jsonb('metadata').notNull().default({}),
  },
  (table) => ({
    appDeviceUniq: uniqueIndex('devices_app_device_uniq').on(table.appId, table.deviceId),
  }),
)

/**
 * GA4/Firebase kimlik köprüsü — `device_id` ↔ GA `user_id` / `user_pseudo_id`.
 *
 * N:N: bir cihazda birden çok kullanıcı login olur, bir kullanıcının birden çok
 * cihazı olur. Bu yüzden `devices` tablosuna kolon değil, ayrı tablo.
 *
 * Tekillik indeksi migration'da `COALESCE(analytics_user_id, '')` ile tanımlı —
 * Drizzle ifade indeksi üretemediği için burada yok. Upsert yazarken
 * `ON CONFLICT` hedefi elle verilmeli.
 */
export const deviceIdentities = pgTable(
  'device_identities',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
    deviceId: text('device_id').notNull(),
    /** GA BigQuery export'taki `user_id`. Yalnız login sonrası dolu. */
    analyticsUserId: text('analytics_user_id'),
    /** GA export'taki `user_pseudo_id` = Firebase `appInstanceID`. İlk açılıştan beri var. */
    analyticsInstanceId: text('analytics_instance_id'),
    firstSeen: timestamp('first_seen', { withTimezone: true }).notNull().defaultNow(),
    lastSeen: timestamp('last_seen', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    userIdx: index('device_identities_user_idx').on(table.appId, table.analyticsUserId),
    instanceIdx: index('device_identities_instance_idx').on(table.appId, table.analyticsInstanceId),
    deviceIdx: index('device_identities_device_idx').on(table.appId, table.deviceId, table.lastSeen),
  }),
)

export const payloadTemplates = pgTable('payload_templates', {
  id: uuid('id').primaryKey().defaultRandom(),
  appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  fieldSchema: jsonb('schema').notNull().default({}),
  defaultData: jsonb('default_data').notNull().default({}),
  platforms: text('platforms').array().notNull().default(sql`'{}'::text[]`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const sessions = pgTable('sessions', {
  id: text('id').primaryKey(),
  appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  platform: text('platform').notNull().default(''),
  appVersion: text('app_version').notNull().default(''),
  osVersion: text('os_version').notNull().default(''),
  model: text('model').notNull().default(''),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
})

export const funnels = pgTable('funnels', {
  id: uuid('id').primaryKey().defaultRandom(),
  appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  steps: jsonb('steps').notNull().default(sql`'[]'::jsonb`),
  globalTimeoutMs: integer('global_timeout_ms').notNull().default(1_800_000),
  targetFilter: jsonb('target_filter').notNull().default(sql`'{}'::jsonb`),
  isActive: boolean('is_active').notNull().default(true),
  triggerMode: text('trigger_mode').notNull().default('session_once'),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const insights = pgTable('insights', {
  id: uuid('id').primaryKey().defaultRandom(),
  appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
  funnelId: uuid('funnel_id').references(() => funnels.id, { onDelete: 'set null' }),
  templateId: uuid('template_id').references(() => payloadTemplates.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  body: text('body').notNull().default(''),
  display: jsonb('display').notNull().default(sql`'{}'::jsonb`),
  action: jsonb('action').notNull().default(sql`'{}'::jsonb`),
  target: jsonb('target').notNull().default(sql`'{"type":"all"}'::jsonb`),
  data: jsonb('data').notNull().default({}),
  targetScreens: jsonb('target_screens').notNull().default(sql`'[]'::jsonb`).$type<string[]>(),
  gclDataStep: integer('gcl_data_step'),
  status: text('status').notNull().default('draft'),
  frequency: jsonb('frequency').notNull().default(sql`'{"max_per_device":1,"window_hours":0}'::jsonb`),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
})

export const insightDeliveries = pgTable(
  'insight_deliveries',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    insightId: uuid('insight_id').notNull().references(() => insights.id, { onDelete: 'cascade' }),
    appId: uuid('app_id').notNull(),
    deviceId: text('device_id').notNull(),
    status: text('status').notNull().default('delivered'),
    funnelId: uuid('funnel_id').references(() => funnels.id, { onDelete: 'set null' }),
    triggerCtx: jsonb('trigger_ctx').notNull().default(sql`'{}'::jsonb`),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }).notNull().defaultNow(),
    userAction: text('user_action'),           // user_closed | auto_closed | permanent_dismiss
    interactedAt: timestamp('interacted_at', { withTimezone: true }),
    actionClickedAt: timestamp('action_clicked_at', { withTimezone: true }), // action_clicked zamanı
  },
  (table) => ({
    insightDeviceIdx: index('idx_deliveries_insight_device').on(table.insightId, table.deviceId),
    deviceDateIdx: index('idx_deliveries_device_date').on(table.deviceId, table.deliveredAt),
  }),
)

export const deeplinkPages = pgTable(
  'deeplink_pages',
  {
    id:          uuid('id').primaryKey().defaultRandom(),
    appId:       uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
    name:        text('name').notNull(),                  // "Bildirimler"
    description: text('description'),                     // "Bildirim listesi sayfası"
    pageCode:    integer('page_code').notNull(),           // RedirectionPageModel raw: 10
    platform:    text('platform').notNull().default('ios'),
    // JSON array: [{ key, type, required, label, defaultValue? }]
    paramSchema: jsonb('param_schema').notNull().default(sql`'[]'::jsonb`),
    isActive:    boolean('is_active').notNull().default(true),
    createdAt:   timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt:   timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    appPageCodeUniq: uniqueIndex('deeplink_pages_app_pagecode_platform_uniq').on(table.appId, table.pageCode, table.platform),
  }),
)

// Registered UI members (UITextField, etc.) sent from SDK via member_register WS message
export const appMembers = pgTable(
  'app_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    appId: uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    label: text('label'),
    elementType: text('element_type').notNull().default('input'),
    screen: text('screen').notNull(),
    platform: text('platform').notNull().default('ios'),
    lastRegisteredAt: timestamp('last_registered_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    appKeyPlatformUniq: uniqueIndex('app_members_app_key_platform_uniq').on(table.appId, table.key, table.platform),
  }),
)

export const integrations = pgTable(
  'integrations',
  {
    id:          uuid('id').primaryKey().defaultRandom(),
    appId:       uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
    type:        text('type').notNull().default('gcl'),
    config:      jsonb('config').notNull().default(sql`'{}'::jsonb`),
    credentials: jsonb('credentials').notNull().default(sql`'{}'::jsonb`),
    isActive:    boolean('is_active').notNull().default(false),
    status:      text('status').notNull().default('pending'),
    lastError:   text('last_error'),
    createdAt:   timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt:   timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    appTypeUniq: uniqueIndex('integrations_app_type_uniq').on(table.appId, table.type),
  }),
)

export const gclQueries = pgTable('gcl_queries', {
  id:          uuid('id').primaryKey().defaultRandom(),
  appId:       uuid('app_id').notNull().references(() => apps.id, { onDelete: 'cascade' }),
  name:        text('name').notNull(),
  description: text('description'),
  expression:  text('expression').notNull(),
  isActive:    boolean('is_active').notNull().default(true),
  createdAt:   timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt:   timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const gclQueryHits = pgTable(
  'gcl_query_hits',
  {
    id:        uuid('id').primaryKey().defaultRandom(),
    queryId:   uuid('query_id').notNull().references(() => gclQueries.id, { onDelete: 'cascade' }),
    appId:     uuid('app_id').notNull(),
    deviceId:  text('device_id').notNull(),
    ts:        timestamp('ts', { withTimezone: true }).notNull(),
    eventData: jsonb('event_data').notNull().default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    queryTsIdx: index('gcl_query_hits_query_ts_idx').on(table.queryId, table.ts),
    appTsIdx:   index('gcl_query_hits_app_ts_idx').on(table.appId, table.ts),
  }),
)

// Relations
export const appsRelations = relations(apps, ({ many }) => ({
  screens: many(screens),
  devices: many(devices),
  sessions: many(sessions),
  funnels: many(funnels),
  insights: many(insights),
  payloadTemplates: many(payloadTemplates),
  integrations: many(integrations),
  gclQueries: many(gclQueries),
  appMembers: many(appMembers),
}))

export const appMembersRelations = relations(appMembers, ({ one }) => ({
  app: one(apps, { fields: [appMembers.appId], references: [apps.id] }),
}))

export const integrationsRelations = relations(integrations, ({ one }) => ({
  app: one(apps, { fields: [integrations.appId], references: [apps.id] }),
}))

export const gclQueriesRelations = relations(gclQueries, ({ one, many }) => ({
  app:  one(apps, { fields: [gclQueries.appId], references: [apps.id] }),
  hits: many(gclQueryHits),
}))

export const gclQueryHitsRelations = relations(gclQueryHits, ({ one }) => ({
  query: one(gclQueries, { fields: [gclQueryHits.queryId], references: [gclQueries.id] }),
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  app: one(apps, { fields: [sessions.appId], references: [apps.id] }),
}))

export const payloadTemplatesRelations = relations(payloadTemplates, ({ one, many }) => ({
  app: one(apps, { fields: [payloadTemplates.appId], references: [apps.id] }),
  insights: many(insights),
}))

export const screensRelations = relations(screens, ({ one, many }) => ({
  app: one(apps, { fields: [screens.appId], references: [apps.id] }),
  parent: one(screens, { fields: [screens.parentId], references: [screens.id], relationName: 'screen_children' }),
  children: many(screens, { relationName: 'screen_children' }),
}))

export const devicesRelations = relations(devices, ({ one }) => ({
  app: one(apps, { fields: [devices.appId], references: [apps.id] }),
}))

export const deviceIdentitiesRelations = relations(deviceIdentities, ({ one }) => ({
  app: one(apps, { fields: [deviceIdentities.appId], references: [apps.id] }),
}))

export const funnelsRelations = relations(funnels, ({ one, many }) => ({
  app: one(apps, { fields: [funnels.appId], references: [apps.id] }),
  insights: many(insights),
}))

export const insightsRelations = relations(insights, ({ one, many }) => ({
  app: one(apps, { fields: [insights.appId], references: [apps.id] }),
  funnel: one(funnels, { fields: [insights.funnelId], references: [funnels.id] }),
  template: one(payloadTemplates, { fields: [insights.templateId], references: [payloadTemplates.id] }),
  deliveries: many(insightDeliveries),
}))

export const insightDeliveriesRelations = relations(insightDeliveries, ({ one }) => ({
  insight: one(insights, { fields: [insightDeliveries.insightId], references: [insights.id] }),
  funnel: one(funnels, { fields: [insightDeliveries.funnelId], references: [funnels.id] }),
}))
