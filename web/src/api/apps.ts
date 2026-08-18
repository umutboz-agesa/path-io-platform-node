import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from './client'
import type { App, AppListResponse, CreateAppInput, UpdateAppInput, SdkConfig } from '../types/api'

// ── Keys ──────────────────────────────────────────────────────────────────────
export const appKeys = {
  all: ['apps'] as const,
  list: (params?: object) => [...appKeys.all, 'list', params] as const,
  detail: (id: string) => [...appKeys.all, 'detail', id] as const,
  sdkConfig: (id: string) => [...appKeys.all, 'sdk-config', id] as const,
}

// ── Queries ───────────────────────────────────────────────────────────────────
export function useApps(params?: { page?: number; limit?: number; search?: string }) {
  return useQuery({
    queryKey: appKeys.list(params),
    queryFn: () =>
      apiClient.get<AppListResponse>('/api/v1/apps', { params }).then((r) => r.data),
  })
}

export function useApp(id: string) {
  return useQuery({
    queryKey: appKeys.detail(id),
    queryFn: () => apiClient.get<App>(`/api/v1/apps/${id}`).then((r) => r.data),
    enabled: !!id,
  })
}

export function useSdkConfig(id: string) {
  return useQuery({
    queryKey: appKeys.sdkConfig(id),
    queryFn: () => apiClient.get<SdkConfig>(`/api/v1/apps/${id}/sdk-config`).then((r) => r.data),
    enabled: !!id,
    refetchInterval: 10_000,
  })
}

// ── Mutations ─────────────────────────────────────────────────────────────────
export function useCreateApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: CreateAppInput) =>
      apiClient.post<App>('/api/v1/apps', data).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: appKeys.all }),
  })
}

export function useUpdateApp(id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: UpdateAppInput) =>
      apiClient.patch<App>(`/api/v1/apps/${id}`, data).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: appKeys.detail(id) })
      qc.invalidateQueries({ queryKey: appKeys.all })
    },
  })
}

export function useDeleteApp() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/v1/apps/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: appKeys.all }),
  })
}
