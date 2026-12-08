export interface App {
  id: string
  name: string
  apiKey: string
  bundleIds: { ios?: string; android?: string }
  platforms: ('ios' | 'android')[]
  config: Record<string, unknown>
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface AppListResponse {
  data: App[]
  meta: { page: number; limit: number; total: number }
}

export interface CreateAppInput {
  name: string
  platforms: ('ios' | 'android')[]
  bundleIds?: { ios?: string; android?: string }
  config?: Record<string, unknown>
}

export interface UpdateAppInput {
  name?: string
  platforms?: ('ios' | 'android')[]
  bundleIds?: { ios?: string; android?: string }
  config?: Record<string, unknown>
}

export interface Screen {
  id: string
  appId: string
  parentId: string | null
  name: string
  displayName: string
  platform: string
  canonicalName: string | null
  firstSeenAt: string
  lastSeenAt: string
  eventCount: number
  metadata: Record<string, unknown>
  createdAt: string
}

export interface ScreenGroup {
  canonicalName: string
  platforms: string[]
  totalEvents: number
  lastSeenAt: string
  members: Screen[]
}

export interface ScreensResponse {
  screens: Screen[]
  groups: ScreenGroup[]
}

export interface SdkConfig {
  api_key: string
  config: Record<string, unknown>
  screens: Screen[]
}

// ── Activity Log ─────────────────────────────────────────────────────────────

export interface ActivityLogEntry {
  time: string
  device_id: string
  session_id: string | null
  screen_name: string
  event_type: string
  duration_ms: number | null
  platform: string
  properties: Record<string, unknown>
  model: string | null
  os_version: string | null
  app_version: string | null
  /**
   * Cihazın GA/Firebase kimliği (`Analytics.setUserID` ile aynı değer).
   * Kullanıcı hiç giriş yapmadıysa veya SDK sürümü bunu bildirmiyorsa null.
   * N:N olduğu için sunucu EN TAZE eşleşmeyi döndürür.
   */
  analytics_user_id: string | null
}

// ── Devices & Sessions ───────────────────────────────────────────────────────

export interface Device {
  id: string
  appId: string
  deviceId: string
  platform: string
  osVersion: string
  appVersion: string
  model: string
  lastSeen: string
  metadata: Record<string, unknown>
}

export interface Session {
  id: string
  appId: string
  deviceId: string
  platform: string
  appVersion: string
  osVersion: string
  model: string
  startedAt: string
  endedAt: string | null
}

export interface ScreenSummary {
  screen_name: string
  views: number
  total_duration_ms: number
  first_seen: string
  last_seen: string
}

export interface ScreenEvent {
  time: string
  screen_name: string
  event_type: string
  duration_ms: number | null
  platform: string
  properties: Record<string, unknown>
}

export interface SessionDetail {
  session: Session
  screenSummary: ScreenSummary[]
  eventList: ScreenEvent[]
}

// ── Payload Templates ────────────────────────────────────────────────────────

export interface PayloadTemplate {
  id: string
  appId: string
  name: string
  description: string | null
  fieldSchema: Record<string, { type: string; required?: boolean }>
  defaultData: Record<string, unknown>
  platforms: ('ios' | 'android')[]
  createdAt: string
  updatedAt: string
}

export interface CreateTemplateInput {
  name: string
  description?: string
  fieldSchema?: Record<string, { type: string; required?: boolean }>
  defaultData?: Record<string, unknown>
  platforms?: ('ios' | 'android')[]
}

export type UpdateTemplateInput = Partial<CreateTemplateInput>

// ── Insights ─────────────────────────────────────────────────────────────────

/** Sürüm ölçütü operatörleri — funnel hedef filtreleriyle aynı mantık. */
export type VersionOp = '=' | '!=' | '<' | '<=' | '>' | '>='

export interface InsightDeviceFilter {
  platform?: 'ios' | 'android'
  /** Operatör verilmezse ön ek eşleşmesi ("3.6" → 3.6.x). */
  appVersion?: string
  appVersionOp?: VersionOp
  osVersion?: string
  osVersionOp?: VersionOp
}

export type InsightTarget =
  | { type: 'all' }
  | { type: 'platform'; platform: 'ios' | 'android' }
  | { type: 'device'; device_id: string }
  | { type: 'devices'; device_ids: string[] }
  | { type: 'filter'; filter: InsightDeviceFilter }

export interface InsightDisplay {
  style: 'banner' | 'modal' | 'toast'
  duration_ms?: number
}

export interface InsightAction {
  type: 'deeplink' | 'url' | 'dismiss' | 'redirect' | 'return_to' | 'set_value'
  url?: string
  page?: number
  screen?: string
  member_key?: string
  suggested_value?: string
  params?: Record<string, string | number | boolean>
}

export interface AppMember {
  id: string
  appId: string
  key: string
  label: string | null
  elementType: string
  screen: string
  platform: string
  lastRegisteredAt: string
  createdAt: string
}

// ── Deeplink Pages ────────────────────────────────────────────────────────────

export interface DeeplinkParamField {
  key: string
  type: 'string' | 'number' | 'boolean'
  required: boolean
  label: string
  defaultValue?: string | number | boolean
}

export interface DeeplinkPage {
  id: string
  appId: string
  name: string
  description: string | null
  pageCode: number
  platform: 'ios' | 'android'
  paramSchema: DeeplinkParamField[]
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface CreateDeeplinkPageInput {
  name: string
  description?: string
  pageCode: number
  platform?: 'ios' | 'android'
  paramSchema?: DeeplinkParamField[]
  isActive?: boolean
}

export interface Insight {
  id: string
  appId: string
  funnelId: string | null
  templateId: string | null
  title: string
  body: string
  display: InsightDisplay | Record<string, never>
  action: InsightAction | Record<string, never>
  target: InsightTarget
  targetScreens: string[]
  gclDataStep: number | null
  data: Record<string, unknown>
  frequency: InsightFrequency
  status: 'draft' | 'active' | 'paused' | 'sent' | 'archived'
  scheduledAt: string | null
  createdAt: string
  sentAt: string | null
}

export interface CreateInsightInput {
  title: string
  body?: string
  display?: InsightDisplay
  action?: InsightAction
  target?: InsightTarget
  targetScreens?: string[]
  gclDataStep?: number
  funnelId?: string
  frequency?: { maxPerDevice: number; windowHours: number }
  data?: Record<string, unknown>
  templateId?: string
  scheduledAt?: string
  status?: 'draft' | 'active' | 'paused' | 'archived'
}

export type UpdateInsightInput = Partial<CreateInsightInput>

// ── Funnels ──────────────────────────────────────────────────────────────────

export interface GclStepConditions {
  category?: string
  event?: string
  screenName?: string
  payloadContent?: string
  payloadValueLt?: number
  payloadValueGt?: number
  transactionOrigin?: string
  severity?: string
  expression?: string
  queryId?: string
  queryName?: string
}

export interface FunnelStep {
  order: number
  source?: 'sdk' | 'gcl'
  // SDK
  screen?: string
  matchType?: 'exact' | 'prefix' | 'regex'
  conditions?: {
    minDurationMs?: number
    eventType?: 'appeared' | 'disappeared' | 'dwell'
  }
  // GCL
  gcl?: GclStepConditions
  timeoutMs?: number
}

export interface FunnelTargetFilter {
  platform?: 'ios' | 'android'
  /** Operatör verilmezse ön ek eşleşmesi ("3.6" → 3.6.x). */
  osVersion?: string
  osVersionOp?: VersionOp
  appVersion?: string
  appVersionOp?: VersionOp
  filterExpression?: string
  deviceIds?: string[]
  allowedScreensOnPush?: string[]
}

export interface Funnel {
  id: string
  appId: string
  name: string
  steps: FunnelStep[]
  globalTimeoutMs: number
  targetFilter: FunnelTargetFilter
  triggerMode: 'session_once' | 'screen_visit'
  isActive: boolean
  startsAt: string | null
  expiresAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateFunnelInput {
  name: string
  steps: FunnelStep[]
  globalTimeoutMs?: number
  targetFilter?: FunnelTargetFilter
  triggerMode?: 'session_once' | 'screen_visit'
  startsAt?: string | null
  expiresAt?: string | null
}

export type UpdateFunnelInput = Partial<CreateFunnelInput> & { isActive?: boolean }

// ── Insight Deliveries ───────────────────────────────────────────────────────

export interface InsightDelivery {
  id: string
  insightId: string
  appId: string
  deviceId: string
  status: 'delivered' | 'failed'
  funnelId: string | null
  triggerCtx: Record<string, unknown>
  deliveredAt: string
  userAction: 'auto_closed' | 'user_closed' | 'action_clicked' | 'permanent_dismiss' | null
  interactedAt: string | null
}

export interface InsightFrequency {
  maxPerDevice: number
  windowHours: number
}

export interface ApiError {
  error: { code: string; message: string; details?: unknown }
}

// WebSocket
export interface LiveEvent {
  type: 'live_event'
  app_id: string
  device: {
    id: string
    platform: string
    os_version: string
    app_version: string
    model: string
  }
  screen: string
  event_type: string
  ts: number
}
