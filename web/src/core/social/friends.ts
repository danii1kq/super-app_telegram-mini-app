import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import type { Person } from './api';

/** Where the viewer stands with another account. */
export type RelationState = 'none' | 'friends' | 'outgoing' | 'incoming' | 'self' | 'blocked';

export interface Relation {
  state: RelationState;
  version?: number;
  request_id?: string;
}

export interface Friend extends Person {
  since: string;
}

export interface FriendRequest {
  id: string;
  person: Person;
  outgoing: boolean;
  version: number;
  created_at: string;
}

export const friendKeys = {
  all: ['friends'] as const,
  list: (query: string) => ['friends', 'list', query] as const,
  requests: (outgoing: boolean) => ['friends', 'requests', outgoing] as const,
  relation: (id: string) => ['friends', 'relation', id] as const,
};

/** Accepted friends, paged, with a search filter. */
export function useFriends(query = '', enabled = true) {
  return useInfiniteQuery({
    queryKey: friendKeys.list(query),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      api<{ friends: Friend[]; next_before: string | null }>(
        `/friends?q=${encodeURIComponent(query)}&before=${pageParam}`,
        { signal },
      ),
    getNextPageParam: (last) => last.next_before ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.friends),
    enabled,
  });
}

/** Pending requests in one direction. */
export function useFriendRequests(outgoing: boolean, enabled = true) {
  return useQuery({
    queryKey: friendKeys.requests(outgoing),
    queryFn: ({ signal }) =>
      api<{ requests: FriendRequest[] }>(
        `/friend-requests?direction=${outgoing ? 'outgoing' : 'incoming'}`,
        { signal },
      ),
    select: (data) => data.requests,
    enabled,
  });
}

/** The viewer's standing with one account. */
export function useRelation(id: string, enabled = true) {
  return useQuery({
    queryKey: friendKeys.relation(id),
    queryFn: ({ signal }) => api<Relation>(`/people/${id}/relation`, { signal }),
    enabled: Boolean(id) && enabled,
  });
}
