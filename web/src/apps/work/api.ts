import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, apiBlob, apiUpload } from '@/shared/api/client';

export type TaskState = 'open' | 'assigned' | 'submitted' | 'completed' | 'cancelled';

export const CATEGORIES = ['drawing', 'scheme', 'modeling', 'calc', 'docs', 'slides', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
export type WorkPortfolio = { kind: 'gallery' } | { kind: 'post'; post_id: string };

export interface Task {
  id: string;
  author_id: string;
  author_name: string;
  title: string;
  category: Category;
  /** help: the author needs something done. offer: the author can do it. */
  kind: 'help' | 'offer';
  body?: string;
  deadline?: string;
  /** Money as a string of minor units: a JSON number would lose precision. */
  budget_minor?: string;
  state: TaskState;
  assignee_id?: string;
  assignee_name?: string;
  version: number;
  created_at: string;
  offers: number;
  files: number;
  mine: boolean;
  assigned: boolean;
  my_offer_id?: string;
  telegram_url?: string;
  portfolio?: WorkPortfolio;
}

export interface Offer {
  id: string;
  author_id: string;
  author_name: string;
  price_minor?: string;
  days?: number;
  message: string;
  state: string;
  created_at: string;
  telegram_url?: string;
  mine: boolean;
}

export interface WorkFile {
  id: string;
  name: string;
  mime: string;
  size: number;
  kind: 'brief' | 'result';
  created_at: string;
}

export const workKeys = {
  all: ['work'] as const,
  board: (kind: string, query: string) => ['work', 'board', kind, query] as const,
  task: (id: string) => ['work', 'task', id] as const,
  offers: (id: string) => ['work', 'offers', id] as const,
  files: (id: string) => ['work', 'files', id] as const,
  mine: (role: string) => ['work', 'mine', role] as const,
};

export function useBoard(kind: 'help' | 'offer', query: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: workKeys.board(kind, query),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      api<{ tasks: Task[]; next_before: string | null }>(
        `/work/tasks?kind=${kind}&q=${encodeURIComponent(query)}&before=${pageParam}`,
        { signal },
      ),
    getNextPageParam: (last) => last.next_before ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.tasks),
    enabled,
  });
}

export function useTask(id: string, enabled = true) {
  return useQuery({
    queryKey: workKeys.task(id),
    queryFn: ({ signal }) => api<Task>(`/work/tasks/${id}`, { signal }),
    enabled: Boolean(id) && enabled,
  });
}

export function useOffers(id: string, enabled = true) {
  return useQuery({
    queryKey: workKeys.offers(id),
    queryFn: ({ signal }) => api<{ offers: Offer[] }>(`/work/tasks/${id}/offers`, { signal }),
    select: (data) => data.offers,
    enabled: Boolean(id) && enabled,
  });
}

export function useFiles(id: string, enabled = true) {
  return useQuery({
    queryKey: workKeys.files(id),
    queryFn: ({ signal }) => api<{ files: WorkFile[] }>(`/work/tasks/${id}/files`, { signal }),
    select: (data) => data.files,
    enabled: Boolean(id) && enabled,
  });
}

export function useMyTasks(role: 'author' | 'doer', enabled = true) {
  return useQuery({
    queryKey: workKeys.mine(role),
    queryFn: ({ signal }) => api<{ tasks: Task[] }>(`/work/mine?role=${role}`, { signal }),
    select: (data) => data.tasks,
    enabled,
  });
}

/** Invalidates the board, the task and its lists after any state change. */
function useRefresh(taskId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: workKeys.all }),
      queryClient.invalidateQueries({ queryKey: ['today'] }),
      queryClient.invalidateQueries({ queryKey: workKeys.task(taskId) }),
      queryClient.invalidateQueries({ queryKey: workKeys.offers(taskId) }),
      queryClient.invalidateQueries({ queryKey: workKeys.files(taskId) }),
    ]);
}

export function useCreateTask() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      title: string;
      category: Category;
      kind: 'help' | 'offer';
      body: string;
      portfolio?: WorkPortfolio;
      deadline?: string;
      budget_minor?: string;
    }) => api<Task>('/work/tasks', { method: 'POST', body: input }),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: workKeys.all }), queryClient.invalidateQueries({ queryKey: ['today'] })]),
  });
}

export function useCreateOffer(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: (input: { message: string; price_minor?: string; days?: number }) =>
      api<Offer>(`/work/tasks/${taskId}/offers`, { method: 'POST', body: input }),
    onSuccess: refresh,
  });
}

export function useWithdrawOffer(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: () => api<{ ok: boolean }>(`/work/tasks/${taskId}/offers`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
}

export function useAssign(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: (offerId: string) =>
      api<Task>(`/work/tasks/${taskId}/assign`, { method: 'POST', body: { offer_id: offerId } }),
    onSuccess: refresh,
  });
}

export function useSubmit(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: () => api<Task>(`/work/tasks/${taskId}/submit`, { method: 'POST', body: {} }),
    onSuccess: refresh,
  });
}

export function useComplete(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: () => api<Task>(`/work/tasks/${taskId}/complete`, { method: 'POST', body: {} }),
    onSuccess: refresh,
  });
}

export function useRework(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: (reason: string) =>
      api<Task>(`/work/tasks/${taskId}/rework`, { method: 'POST', body: { reason } }),
    onSuccess: refresh,
  });
}

export function useCancelTask(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: (reason: string) =>
      api<{ ok: boolean }>(`/work/tasks/${taskId}/cancel`, { method: 'POST', body: { reason } }),
    onSuccess: refresh,
  });
}

export function useUploadFile(taskId: string) {
  const refresh = useRefresh(taskId);
  return useMutation({
    mutationFn: ({ file, kind }: { file: File; kind: 'brief' | 'result' }) =>
      // The endpoint takes the raw body with its own type, so the file travels
      // as-is and the name goes in the query: no multipart parsing on the server.
      apiUpload<WorkFile>(
        `/work/tasks/${taskId}/files?kind=${kind}&name=${encodeURIComponent(file.name)}`,
        file,
        file.type || 'application/octet-stream',
      ),
    onSuccess: refresh,
  });
}

/** Downloads a private file as a blob and hands it to the browser. */
export async function downloadWorkFile(taskId: string, file: WorkFile) {
  const blob = await apiBlob(`/work/tasks/${taskId}/files/${file.id}`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  link.click();
  // The object URL is released once the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
