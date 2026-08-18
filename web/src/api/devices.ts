import { useQuery } from '@tanstack/react-query'
import { apiClient } from './client'
import type { Device, Session, SessionDetail, ActivityLogEntry } from '../types/api'

export const activityKeys = {
  log: (appId: string, params?: object) => ['apps', appId, 'activity', params] as const,
}

export function useActivityLog(appId: string, params?: { limit?: number; offset?: number; deviceId?: string }) {
  return useQuery({
    queryKey: activityKeys.log(appId, params),
    queryFn: () =>
      apiClient
        .get<{ data: ActivityLogEntry[]; meta: { limit: number; offset: number } }>(
          `/api/v1/apps/${appId}/activity`,
          { params },
        )
        .then((r) => r.data),
    enabled: !!appId,
    refetchInterval: params?.deviceId ? false : 5000,
  })
}

export const deviceKeys = {
  list: (appId: string) => ['apps', appId, 'devices'] as const,
  sessions: (appId: string, deviceId: string) => ['apps', appId, 'devices', deviceId, 'sessions'] as const,
  allSessions: (appId: string) => ['apps', appId, 'sessions'] as const,
  sessionDetail: (appId: string, sessionId: string) => ['apps', appId, 'sessions', sessionId] as const,
}

export function useDevices(appId: string) {
  return useQuery({
    queryKey: deviceKeys.list(appId),
    queryFn: () =>
      apiClient.get<{ data: Device[] }>(`/api/v1/apps/${appId}/devices`).then((r) => r.data.data),
    enabled: !!appId,
  })
}

export function useDeviceSessions(appId: string, deviceId: string) {
  return useQuery({
    queryKey: deviceKeys.sessions(appId, deviceId),
    queryFn: () =>
      apiClient.get<{ data: Session[] }>(`/api/v1/apps/${appId}/devices/${deviceId}/sessions`).then((r) => r.data.data),
    enabled: !!appId && !!deviceId,
  })
}

export function useAppSessions(appId: string) {
  return useQuery({
    queryKey: deviceKeys.allSessions(appId),
    queryFn: () =>
      apiClient.get<{ data: Session[] }>(`/api/v1/apps/${appId}/sessions`).then((r) => r.data.data),
    enabled: !!appId,
  })
}

export function useSessionDetail(appId: string, sessionId: string) {
  return useQuery({
    queryKey: deviceKeys.sessionDetail(appId, sessionId),
    queryFn: () =>
      apiClient.get<SessionDetail>(`/api/v1/apps/${appId}/sessions/${sessionId}`).then((r) => r.data),
    enabled: !!appId && !!sessionId,
  })
}
