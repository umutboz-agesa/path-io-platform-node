import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from './client'
import type { DeeplinkPage, CreateDeeplinkPageInput } from '../types/api'

const key = (appId: string) => ['deeplink-pages', appId]

export function useDeeplinkPages(appId: string) {
  return useQuery({
    queryKey: key(appId),
    queryFn: () => apiClient.get<{ data: DeeplinkPage[] }>(`/api/v1/apps/${appId}/deeplink-pages`).then((r) => r.data.data),
    enabled: !!appId,
  })
}

export function useCreateDeeplinkPage(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: CreateDeeplinkPageInput) =>
      apiClient.post<DeeplinkPage>(`/api/v1/apps/${appId}/deeplink-pages`, input).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(appId) }),
  })
}

export function useUpdateDeeplinkPage(appId: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Partial<CreateDeeplinkPageInput>) =>
      apiClient.patch<DeeplinkPage>(`/api/v1/apps/${appId}/deeplink-pages/${id}`, input).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(appId) }),
  })
}

export function useDeleteDeeplinkPage(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.delete(`/api/v1/apps/${appId}/deeplink-pages/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(appId) }),
  })
}
