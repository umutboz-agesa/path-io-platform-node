import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from './client'
import type { Insight, CreateInsightInput, UpdateInsightInput } from '../types/api'

export const insightKeys = {
  all: (appId: string) => ['apps', appId, 'insights'] as const,
  detail: (appId: string, id: string) => ['apps', appId, 'insights', id] as const,
}

export function useInsights(appId: string) {
  return useQuery({
    queryKey: insightKeys.all(appId),
    queryFn: () =>
      apiClient.get<{ data: Insight[] }>(`/api/v1/apps/${appId}/insights`).then((r) => r.data.data),
    enabled: !!appId,
  })
}

export function useCreateInsight(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: CreateInsightInput) =>
      apiClient.post<Insight>(`/api/v1/apps/${appId}/insights`, data).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: insightKeys.all(appId) }),
  })
}

export function useUpdateInsight(appId: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: UpdateInsightInput) =>
      apiClient.patch<Insight>(`/api/v1/apps/${appId}/insights/${id}`, data).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: insightKeys.all(appId) }),
  })
}

export function useDeleteInsight(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/v1/apps/${appId}/insights/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: insightKeys.all(appId) }),
  })
}

export function useSendInsight(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.post<{ success: boolean; sent: number }>(`/api/v1/apps/${appId}/insights/${id}/send`).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: insightKeys.all(appId) }),
  })
}
