import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import axios from 'axios'
import type { Funnel, CreateFunnelInput, UpdateFunnelInput, InsightDelivery } from '../types/api'

const api = axios.create({ baseURL: 'http://localhost:3000' })

const keys = {
  list: (appId: string) => ['funnels', appId] as const,
  history: (appId: string, funnelId: string) => ['funnel-history', appId, funnelId] as const,
}

export function useFunnels(appId: string) {
  return useQuery({
    queryKey: keys.list(appId),
    queryFn: async () => {
      const res = await api.get<{ data: Funnel[] }>(`/api/v1/apps/${appId}/funnels`)
      return res.data.data
    },
    enabled: !!appId,
  })
}

export function useCreateFunnel(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateFunnelInput) => api.post(`/api/v1/apps/${appId}/funnels`, input).then((r) => r.data as Funnel),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list(appId) }),
  })
}

export function useUpdateFunnel(appId: string, funnelId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateFunnelInput) =>
      api.patch(`/api/v1/apps/${appId}/funnels/${funnelId}`, input).then((r) => r.data as Funnel),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list(appId) }),
  })
}

export function useToggleFunnel(appId: string, funnelId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (isActive: boolean) =>
      api.patch(`/api/v1/apps/${appId}/funnels/${funnelId}/toggle`, { isActive }).then((r) => r.data as Funnel),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list(appId) }),
  })
}

export function useDeleteFunnel(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (funnelId: string) => api.delete(`/api/v1/apps/${appId}/funnels/${funnelId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.list(appId) }),
  })
}

export function useRestartFunnel(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (funnelId: string) =>
      api.post(`/api/v1/apps/${appId}/funnels/${funnelId}/restart`).then((r) => r.data as { success: boolean }),
    onSuccess: (_data, funnelId) => {
      qc.invalidateQueries({ queryKey: keys.list(appId) })
      qc.invalidateQueries({ queryKey: keys.history(appId, funnelId) })
    },
  })
}

export interface DeviceSummary {
  deviceId: string
  total: number
  delivered: number
  failed: number
  actionCount: number
  clickCount: number
  lastDeliveredAt: string
  lastActionClickedAt: string | null
  lastUserAction: string | null
}

export interface HistoryFilters {
  limit?: number
  offset?: number
  status?: string
  userAction?: string
  deviceId?: string
}

export interface HistoryResponse {
  data: InsightDelivery[]
  meta: { total: number; limit: number; offset: number }
}

export function useFunnelDeviceSummary(appId: string, funnelId: string) {
  return useQuery({
    queryKey: [...keys.history(appId, funnelId), 'devices'],
    queryFn: async () => {
      const res = await api.get<{ data: DeviceSummary[] }>(
        `/api/v1/apps/${appId}/funnels/${funnelId}/history/devices`,
      )
      return res.data.data
    },
    enabled: !!appId && !!funnelId,
    refetchInterval: 5_000,
  })
}

export function useFunnelHistory(appId: string, funnelId: string, filters: HistoryFilters = {}) {
  return useQuery({
    queryKey: [...keys.history(appId, funnelId), filters],
    queryFn: async () => {
      const params = new URLSearchParams()
      if (filters.limit !== undefined)      params.set('limit', String(filters.limit))
      if (filters.offset !== undefined)     params.set('offset', String(filters.offset))
      if (filters.status)                   params.set('status', filters.status)
      if (filters.userAction !== undefined) params.set('userAction', filters.userAction)
      if (filters.deviceId)                 params.set('deviceId', filters.deviceId)

      const res = await api.get<HistoryResponse>(
        `/api/v1/apps/${appId}/funnels/${funnelId}/history?${params.toString()}`,
      )
      return res.data
    },
    enabled: !!appId && !!funnelId,
    refetchInterval: 5_000,
  })
}
