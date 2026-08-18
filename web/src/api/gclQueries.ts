import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { apiClient } from './client'

export interface GclQuery {
  id: string
  appId: string
  name: string
  description: string | null
  expression: string
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface GclQueryHit {
  id: string
  queryId: string
  appId: string
  deviceId: string
  ts: string
  eventData: Record<string, unknown>
  createdAt: string
}

const base = (appId: string) => `/api/v1/apps/${appId}/gcl-queries`

export function useGclQueries(appId: string) {
  return useQuery<GclQuery[]>({
    queryKey: ['gcl-queries', appId],
    queryFn: () => apiClient.get<GclQuery[]>(base(appId)).then((r) => r.data),
    enabled: !!appId,
  })
}

export function useGclQueryHits(appId: string, queryId: string, enabled: boolean) {
  return useQuery<GclQueryHit[]>({
    queryKey: ['gcl-query-hits', appId, queryId],
    queryFn: () =>
      apiClient.get<GclQueryHit[]>(`${base(appId)}/${queryId}/hits?limit=100`).then((r) => r.data),
    enabled: enabled && !!queryId,
    refetchInterval: 3_000,
  })
}

export function useLatestGclQueryHit(appId: string, queryId: string | undefined) {
  return useQuery<GclQueryHit | null>({
    queryKey: ['gcl-query-hit-latest', appId, queryId],
    queryFn: () =>
      apiClient
        .get<GclQueryHit[]>(`${base(appId)}/${queryId}/hits?limit=1`)
        .then((r) => r.data[0] ?? null),
    enabled: !!appId && !!queryId,
    staleTime: 30_000,
  })
}

export function useCreateGclQuery(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: Partial<GclQuery>) =>
      apiClient.post<GclQuery>(base(appId), body).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gcl-queries', appId] }),
  })
}

export function useUpdateGclQuery(appId: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: Partial<GclQuery>) =>
      apiClient.put<GclQuery>(`${base(appId)}/${id}`, body).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gcl-queries', appId] }),
  })
}

export function useDeleteGclQuery(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`${base(appId)}/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gcl-queries', appId] }),
  })
}

export function useDeleteGclQueryHits(appId: string, queryId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (ids?: string[]) =>
      apiClient.delete(`${base(appId)}/${queryId}/hits`, { data: ids?.length ? { ids } : undefined }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['gcl-query-hits', appId, queryId] }),
  })
}
