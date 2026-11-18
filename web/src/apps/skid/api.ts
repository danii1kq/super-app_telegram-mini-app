import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import { parseCatalog } from './model';

export function useSkidCatalog() {
  return useQuery({
    queryKey: ['skid', 'almaty'],
    queryFn: async ({ signal }) => {
      const response = await fetch('/skid/catalog.json', { signal, cache: 'no-cache' });
      if (!response.ok) throw new Error('Catalogue unavailable');
      return parseCatalog(await response.json());
    },
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: true,
  });
}

interface Subscriptions { sections: string[]; bot_opt_in: boolean }
export function useSkidSubscriptions(userId?: string) {
  return useQuery({ queryKey: ['skid', 'subscriptions', userId], enabled: !!userId,
    queryFn: () => api<Subscriptions>('/skid/subscriptions') });
}
export function useSetSkidSubscription(userId?: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: ({ section, enabled }: { section: string; enabled: boolean }) => api<Subscriptions>(`/skid/subscriptions/${section}`, { method: 'PUT', body: { enabled } }),
    onSuccess: data => cache.setQueryData(['skid', 'subscriptions', userId], data),
  });
}
