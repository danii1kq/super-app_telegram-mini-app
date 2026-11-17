import { useQuery } from '@tanstack/react-query';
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
