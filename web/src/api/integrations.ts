import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from './client'

export interface GclConfig {
  projectId: string
  subscriptionName: string
  logFilter?: string
}

export interface GclCredentials {
  type: 'service_account'
  project_id: string
  private_key_id: string
  private_key: string
  client_email: string
  client_id: string
  auth_uri: string
  token_uri: string
  [key: string]: unknown
}

export interface Integration {
  id: string
  appId: string
  type: 'gcl'
  config: GclConfig
  credentials: Partial<GclCredentials>
  isActive: boolean
  status: 'pending' | 'connected' | 'error'
  lastError: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateIntegrationInput {
  type: 'gcl'
  config: GclConfig
  credentials: GclCredentials
  isActive?: boolean
}

export interface UpdateIntegrationInput {
  config?: GclConfig
  credentials?: GclCredentials
  isActive?: boolean
}

export const integrationKeys = {
  all: (appId: string) => ['integrations', appId] as const,
}

export function useIntegrations(appId: string) {
  return useQuery({
    queryKey: integrationKeys.all(appId),
    queryFn: () =>
      apiClient.get<Integration[]>(`/api/v1/apps/${appId}/integrations`).then((r) => r.data),
    enabled: !!appId,
  })
}

export function useCreateIntegration(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: CreateIntegrationInput) =>
      apiClient.post<Integration>(`/api/v1/apps/${appId}/integrations`, data).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: integrationKeys.all(appId) }),
  })
}

export function useUpdateIntegration(appId: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: UpdateIntegrationInput) =>
      apiClient.put<Integration>(`/api/v1/apps/${appId}/integrations/${id}`, data).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: integrationKeys.all(appId) }),
  })
}

export function useDeleteIntegration(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      apiClient.delete(`/api/v1/apps/${appId}/integrations/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: integrationKeys.all(appId) }),
  })
}

export function useTestIntegration(appId: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () =>
      apiClient
        .post<{ ok: boolean; message?: string; error?: string }>(
          `/api/v1/apps/${appId}/integrations/${id}/test`,
        )
        .then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: integrationKeys.all(appId) }),
  })
}
