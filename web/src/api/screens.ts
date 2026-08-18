import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from './client'
import type { ScreensResponse } from '../types/api'

export function useScreens(appId: string) {
  return useQuery({
    queryKey: ['screens', appId],
    queryFn: () => apiClient.get<ScreensResponse>(`/api/v1/apps/${appId}/screens`).then(res => res.data),
    enabled: !!appId,
    refetchInterval: 10_000,
  })
}

export function useUpdateScreenCanonical(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, canonicalName }: { id: string; canonicalName: string | null }) =>
      apiClient.patch(`/api/v1/apps/${appId}/screens/${id}`, { canonicalName }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['screens', appId] }),
  })
}

export function useDeleteScreen(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/v1/apps/${appId}/screens/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['screens', appId] }),
  })
}
