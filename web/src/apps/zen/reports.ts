import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { zenApi } from '@/app/zenAccess';

export type ZenReportCategory = 'dangerous_advice' | 'incorrect_answer' | 'rude' | 'technical_error';
export type ZenReportStatus = 'new' | 'review' | 'closed';

export interface ZenReport {
  id: string;
  category: ZenReportCategory;
  status: ZenReportStatus;
  created_at: string;
  technical?: { client?: string; language?: string };
  excerpt?: { user_text: string; assistant_text: string };
}

export function useZenReport() {
  return useMutation({
    mutationFn: (input: { messageId: string; userMessageId?: string; category: ZenReportCategory; clientId: string; language: string }) =>
      zenApi<{ report: ZenReport }>('/sruzen/reports', {
        method: 'POST', clientId: input.clientId,
        body: {
          message_id: input.messageId, category: input.category, include_pair: Boolean(input.userMessageId),
          ...(input.userMessageId ? { pair: { user_message_id: input.userMessageId, assistant_message_id: input.messageId } } : {}),
          technical: { client: 'srunal-web', language: input.language },
        },
      }),
    retry: false,
  });
}

export function useAdminZenReports(status: ZenReportStatus, enabled: boolean) {
  return useQuery({
    queryKey: ['admin', 'zen-reports', status],
    queryFn: ({ signal }) => api<{ reports: ZenReport[] }>(`/admin/sruzen/reports?status=${status}`, { signal }),
    select: data => data.reports,
    enabled,
    staleTime: 0,
  });
}

export function useAdminZenReportStatus() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: ZenReportStatus }) =>
      api<{ report: ZenReport }>(`/admin/sruzen/reports/${id}/status`, { method: 'POST', body: { status } }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['admin', 'zen-reports'] }),
  });
}
