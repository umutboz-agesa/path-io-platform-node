// ─── SDK → Server ────────────────────────────────────

export interface SdkInitMessage {
  type: 'sdk_init'
  api_key: string
  bundle_id: string
  session_id: string
  device: {
    id: string
    platform: 'ios' | 'android'
    os_version: string
    app_version: string
    model: string
  }
}

export interface ScreenEventMessage {
  type: 'screen_event'
  api_key: string
  device_id: string
  session_id?: string
  payload: {
    screen: string
    event: 'screen_view' | 'screen_exit' | string
    ts: number
    duration_ms?: number
    props?: Record<string, unknown>
  }
}

export interface InsightOptoutMessage {
  type: 'insight_optout'
  api_key: string
  device_id: string
  insight_id: string
}

export interface InsightActionMessage {
  type: 'insight_action'
  api_key: string
  device_id: string
  insight_id: string
  action: string
}

export interface MemberRegisterMessage {
  type: 'member_register'
  api_key: string
  device_id: string
  key: string
  element_type?: string
  screen: string
  platform?: string
}

/**
 * GA4/Firebase kimlik köprüsü.
 *
 * `analytics_id`  → GA BigQuery export'taki `user_id` (Analytics.setUserID ile aynı
 *                   değer). Yalnız login sonrası dolu.
 * `instance_id`   → GA'daki `user_pseudo_id` (Firebase appInstanceID). İlk açılıştan
 *                   beri var, login gerektirmez.
 *
 * İkisi de opsiyonel ama en az biri dolu olmalı; ikisi de boşsa mesaj yok sayılır.
 */
export interface AnalyticsIdMessage {
  type: 'analytics_id'
  api_key: string
  device_id: string
  analytics_id?: string
  instance_id?: string
}

export type SdkInboundMessage = SdkInitMessage | ScreenEventMessage | InsightOptoutMessage | InsightActionMessage | MemberRegisterMessage | AnalyticsIdMessage
export type SdkIncomingMessage = SdkInboundMessage

// ─── Server → SDK ────────────────────────────────────

export interface InsightPushMessage {
  type: 'insight'
  insight_id: string
  title: string
  body?: string
  target_screen?: string
  action?: {
    type: 'deeplink' | 'url' | 'dismiss'
    url?: string
  }
  display?: {
    style: 'banner' | 'modal' | 'toast'
    duration_ms?: number
  }
  data?: Record<string, unknown>
}

export interface DataPushMessage {
  type: 'data_push'
  event: string
  data: Record<string, unknown>
}

export interface ConfigUpdateMessage {
  type: 'config_update'
  config: {
    flush_interval_ms?: number
    batch_size?: number
    [key: string]: unknown
  }
}

export interface InitErrorMessage {
  type: 'init_error'
  code: 'UNAUTHORIZED' | 'BUNDLE_ID_MISMATCH' | 'APP_NOT_FOUND' | 'INTERNAL'
  message: string
}

export interface InitSuccessMessage {
  type: 'init_ok'
  app_id: string
  session_id: string
}

export type SdkOutboundMessage = InsightPushMessage | DataPushMessage | ConfigUpdateMessage | InitErrorMessage | InitSuccessMessage
export type SdkOutgoingMessage = SdkOutboundMessage

// ─── Server → Portal ─────────────────────────────────

export interface LiveEventMessage {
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

export type PortalOutboundMessage = LiveEventMessage
export type PortalOutgoingMessage = PortalOutboundMessage
