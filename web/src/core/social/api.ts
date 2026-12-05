import { infiniteQueryOptions, queryOptions, useInfiniteQuery, useQuery, type InfiniteData } from '@tanstack/react-query';
import { api } from '@/shared/api/client';
import type { AttachmentMeta } from './useAttachment';

export interface PollInput {
  question: string;
  options: string[];
  multiple: boolean;
  voter_visibility: 'anonymous' | 'author' | 'readers';
  results_after_close: boolean;
  closes_at: string | null;
}

export interface Poll extends PollInput {
  closed: boolean;
  my_choices: number[];
  version: number;
  counts?: number[];
  can_see_voters: boolean;
  server_time?: string;
  local_deadline?: number;
}

export function stampPoll(poll: Poll): Poll {
  if (poll.closes_at && poll.server_time) {
    poll.local_deadline = Date.now() + Date.parse(poll.closes_at) - Date.parse(poll.server_time);
  }
  return poll;
}

function stampPost(post: Post): Post {
  if (post.poll) stampPoll(post.poll);
  return post;
}

export interface Post {
  id: string;
  author_id: string;
  author_name: string;
  body: string;
  audience: 'public' | 'followers' | 'community';
  community_id?: string;
  created_at: string;
  edited_at?: string;
  likes: number;
  comments: number;
  liked_by_me: boolean;
  views: number;
  shares: number;
  saved: boolean;
  watching?: boolean;
  poll?: Poll;
  /** Metadata only: the bytes are fetched per card when it nears the viewport. */
  attachment?: AttachmentMeta;
}

/** Query keys start with the app id so a feed refresh never resets other apps. */
export const feedKeys = {
  all: ['social', 'feed'] as const,
  comments: (postId: string) => ['social', 'comments', postId] as const,
  people: (query: string) => ['social', 'people', query] as const,
  post: (id: string) => ['social', 'post', id] as const,
  profiles: ['social', 'profile'] as const,
  profile: (id: string) => ['social', 'profile', id] as const,
  authorPostsAll: ['social', 'author-posts'] as const,
  authorPosts: (id: string) => ['social', 'author-posts', id] as const,
  personFriends: (id: string) => ['social', 'person-friends', id] as const,
  viewed: (viewerId: string, postId: string) => ['social', 'viewed', viewerId, postId] as const,
};

export type FeedMode = '' | 'saved' | 'friends';

export type FeedPageData = { posts: Post[]; next_before: string | null; through?: string };

export async function feedPage(mode: FeedMode, before = '', query = '', through?: string, signal?: AbortSignal) {
  const params = new URLSearchParams({ before, mode });
  if (query) params.set('q', query);
  if (through !== undefined) params.set('through', through);
  const result = await api<FeedPageData>(`/feed?${params}`, { signal });
  result.posts.forEach(stampPost);
  return result;
}

export function feedOptions(mode: FeedMode = '', query = '') {
  const queryKey = query ? [...feedKeys.all, mode, query] : mode ? [...feedKeys.all, mode] : feedKeys.all;
  return infiniteQueryOptions({
    queryKey,
    initialPageParam: '',
    // The three filters and the latest search keep their loaded pages for this session.
    gcTime: Infinity,
    queryFn: async ({ pageParam, signal, client }) => {
      const buffered = !query && mode !== 'saved';
      const through = buffered ? client.getQueryData<InfiniteData<FeedPageData>>(queryKey)?.pages[0]?.through : undefined;
      const page = await feedPage(mode, pageParam, query, through, signal);
      return buffered ? { ...page, through: through ?? page.posts[0]?.id ?? '0' } : page;
    },
    getNextPageParam: (last) => last.next_before ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.posts),
  });
}

export function useFeed(enabled = true, mode: FeedMode = '', query = '') {
  return useInfiniteQuery({ ...feedOptions(mode, query), enabled });
}

export interface Comment {
  id: string;
  post_id: string;
  author_id: string;
  author_name: string;
  body: string;
  created_at: string;
  reply_to?: { id: string; author_name: string; body: string };
  reply_to_id?: string;
  attachment?: AttachmentMeta;
  reply_count?: number;
}

export interface Person {
  id: string;
  public_name: string;
  username?: string;
  following: boolean;
  is_me: boolean;
}

export interface UserProfile extends Person {
  follows_you: boolean;
  is_friend: boolean;
  followers: number;
  following_count: number;
  friends_count: number;
  friends_visible: boolean;
  posts_count: number;
  joined_at: string;
  telegram_url: string | null;
}

export function postOptions(id: string) {
  return queryOptions({ queryKey: feedKeys.post(id), queryFn: ({ signal }) => api<Post>(`/posts/${id}`, { signal }).then(stampPost) });
}

export function usePost(id: string, enabled = true) {
  return useQuery({ ...postOptions(id), enabled: Boolean(id) && enabled });
}

export function useUserProfile(id: string, enabled = true) {
  return useQuery({ queryKey: feedKeys.profile(id), queryFn: ({ signal }) => api<UserProfile>(`/people/${id}`, { signal }), enabled: Boolean(id) && enabled });
}

export function useAuthorPosts(id: string, enabled = true) {
  return useInfiniteQuery({
    queryKey: feedKeys.authorPosts(id), initialPageParam: '',
    queryFn: async ({ pageParam, signal }) => {
      const page = await api<FeedPageData>(`/people/${id}/posts?before=${pageParam}`, { signal });
      page.posts.forEach(stampPost);
      return page;
    },
    getNextPageParam: (page) => page.next_before ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.posts), enabled: Boolean(id) && enabled,
  });
}

/** Friends of one account, for the profile screen. */
export function usePersonFriends(id: string, enabled = true) {
  return useQuery({
    queryKey: feedKeys.personFriends(id),
    queryFn: ({ signal }) => api<{ friends: Person[]; visible: boolean }>(`/people/${id}/friends`, { signal }),
    enabled: Boolean(id) && enabled,
  });
}

/** The directory: everyone the viewer can write to. */
export function usePeople(enabled = true, query = '') {
  return useQuery({
    queryKey: feedKeys.people(query),
    queryFn: () => api<{ people: Person[] }>(`/people?q=${encodeURIComponent(query)}`),
    select: (data) => data.people,
    enabled,
  });
}
