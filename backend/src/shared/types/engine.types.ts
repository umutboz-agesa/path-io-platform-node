export interface GclStepConditions {
  category?: string
  event?: string
  screenName?: string
  payloadContent?: string
  payloadValueLt?: number
  payloadValueGt?: number
  transactionOrigin?: string
  severity?: string
  expression?: string         // free-form: payload.content = "x" AND payload.value < 2000
}

export interface FunnelStep {
  order: number
  source: 'sdk' | 'gcl'
  // SDK step
  screen?: string
  matchType?: 'exact' | 'prefix' | 'regex'
  conditions?: {
    minDurationMs?: number
    eventType?: 'appeared' | 'disappeared' | 'dwell'
  }
  // GCL step
  gcl?: GclStepConditions
  timeoutMs?: number
}

export interface FunnelTargetFilter {
  platform?: 'ios' | 'android'
  osVersion?: string
  appVersion?: string
  filterExpression?: string
  deviceIds?: string[]            // specific device IDs (empty/undefined = all)
  allowedScreensOnPush?: string[] // check device is on one of these screens at push time
}

export interface FunnelDefinition {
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

export interface FunnelState {
  funnelId: string
  deviceId: string
  currentStep: number
  startedAt: number
  stepEnteredAt: number
  completed: boolean
  gclData?: Record<number, Record<string, string>>  // step order → flattened payload
}

export interface TriggerContext {
  funnelId: string
  deviceId: string
  appId: string
  completedAt: number
  stepsCompleted: number
  totalSteps: number
  triggerReason: 'funnel_completed' | 'funnel_timeout'
  screenName: string
  source?: 'sdk' | 'gcl'
  gclPayloads?: Record<number, Record<string, string>>  // step order → flattened payload
}

export interface InsightFrequency {
  maxPerDevice: number
  windowHours: number
}
