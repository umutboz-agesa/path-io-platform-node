import { useQuery } from '@tanstack/react-query'
import { apiClient } from './client'
import type { AppMember } from '../types/api'

export function useMembers(appId: string, screen?: string) {
  return useQuery({
    queryKey: ['members', appId, screen],
    queryFn: () => {
      const url = screen
        ? `/api/v1/apps/${appId}/members?screen=${encodeURIComponent(screen)}`
        : `/api/v1/apps/${appId}/members`
      return apiClient.get<{ data: AppMember[] }>(url).then((r) => r.data.data)
    },
    enabled: !!appId,
  })
}
