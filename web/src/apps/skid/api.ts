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

export interface PriceWatch { offer_id: string; title: string; store: string; target_price: number; price: number; available: boolean }
export interface Watches { watches: PriceWatch[]; bot_opt_in: boolean }
export function usePriceWatches(userId?: string) {
  return useQuery({ queryKey: ['skid', 'watches', userId], enabled: !!userId, queryFn: () => api<Watches>('/skid/watches') });
}
export function useSetPriceWatch(userId?: string) {
  const cache = useQueryClient();
  return useMutation({ mutationFn: ({ id, target }: { id: string; target: number | null }) => api<Watches>(`/skid/watches/${encodeURIComponent(id)}`, target === null ? { method: 'DELETE' } : { method: 'PUT', body: { target_price: target } }),
    onSuccess: data => cache.setQueryData(['skid', 'watches', userId], data) });
}
export interface PriceHistory { points: { at: string; price: number }[]; minimum: number | null }
export function usePriceHistory(offerId: string, userId?: string) {
  return useQuery({ queryKey: ['skid', 'history', offerId, userId], enabled: !!userId,
    queryFn: () => api<PriceHistory>(`/skid/offers/${encodeURIComponent(offerId)}/history`), staleTime: 30_000, refetchInterval: 30_000 });
}
