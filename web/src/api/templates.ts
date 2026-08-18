import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { apiClient } from './client'
import type { PayloadTemplate, CreateTemplateInput, UpdateTemplateInput } from '../types/api'

export const templateKeys = {
  all: (appId: string) => ['apps', appId, 'templates'] as const,
  detail: (appId: string, id: string) => ['apps', appId, 'templates', id] as const,
}

export function useTemplates(appId: string) {
  return useQuery({
    queryKey: templateKeys.all(appId),
    queryFn: () =>
      apiClient.get<{ data: PayloadTemplate[] }>(`/api/v1/apps/${appId}/payload-templates`).then((r) => r.data.data),
    enabled: !!appId,
  })
}

export function useTemplate(appId: string, id: string) {
  return useQuery({
    queryKey: templateKeys.detail(appId, id),
    queryFn: () =>
      apiClient.get<PayloadTemplate>(`/api/v1/apps/${appId}/payload-templates/${id}`).then((r) => r.data),
    enabled: !!appId && !!id,
  })
}

export function useCreateTemplate(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: CreateTemplateInput) =>
      apiClient.post<PayloadTemplate>(`/api/v1/apps/${appId}/payload-templates`, data).then((r) => r.data),
    onSuccess: () => qc.invalidateQueries({ queryKey: templateKeys.all(appId) }),
  })
}

export function useUpdateTemplate(appId: string, id: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: UpdateTemplateInput) =>
      apiClient.patch<PayloadTemplate>(`/api/v1/apps/${appId}/payload-templates/${id}`, data).then((r) => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: templateKeys.all(appId) })
      qc.invalidateQueries({ queryKey: templateKeys.detail(appId, id) })
    },
  })
}

export function useDeleteTemplate(appId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`/api/v1/apps/${appId}/payload-templates/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: templateKeys.all(appId) }),
  })
}
