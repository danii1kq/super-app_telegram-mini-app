import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { onAppActivityChange } from '../../../../shared/miniapp';
import { api, getSessionGeneration, isCurrentSession } from '@/shared/api/client';
import { feedKeys, stampPoll, type FeedPageData, type Poll, type Post } from './api';

type State = 'waiting' | 'closed' | 'updating' | 'failed';
type Watch = {
  id: string;
  deadline: number;
  state: State;
  visible: boolean;
  update: (state: State) => void;
};

const watches = new Map<Element, Watch>();
let io: IntersectionObserver | undefined;
let activity: (() => void) | undefined;
let active = false;
let timer: number | undefined;

function setState(watch: Watch, state: State) {
  if (watch.state === state) return;
  watch.state = state;
  watch.update(state);
}

export function applyPolls(cache: QueryClient, results: ReadonlyMap<string, Poll | undefined>) {
  const update = (post: Post) => {
    if (!results.has(post.id)) return post;
    const poll = results.get(post.id);
    if (poll && post.poll?.closed && !poll.closed) return post;
    return { ...post, poll };
  };
  for (const queryKey of [feedKeys.all, feedKeys.authorPostsAll]) {
    cache.setQueriesData<InfiniteData<FeedPageData>>({ queryKey }, data => data && ({
      ...data, pages: data.pages.map(page => ({ ...page, posts: page.posts.map(update) })),
    }));
  }
  for (const id of results.keys()) {
    cache.setQueryData<Post>(feedKeys.post(id), post => post && update(post));
  }
}

function schedule(cache: QueryClient) {
  window.clearTimeout(timer);
  if (!active) return;
  const now = Date.now();
  let next = Infinity;
  for (const watch of watches.values()) {
    if (watch.state === 'waiting') next = Math.min(next, watch.deadline);
    if (watch.state === 'closed' && watch.visible) next = now;
  }
  if (Number.isFinite(next)) {
    timer = window.setTimeout(() => void refresh(cache), Math.min(2_147_483_647, Math.max(0, next - now) + 75));
  }
}

async function refresh(cache: QueryClient) {
  if (!active) return;
  const now = Date.now();
  const due = new Map<string, Watch[]>();
  for (const watch of watches.values()) {
    if (watch.state === 'waiting' && watch.deadline <= now) setState(watch, 'closed');
    if (watch.state !== 'closed' || !watch.visible) continue;
    const entries = due.get(watch.id) ?? [];
    entries.push(watch);
    due.set(watch.id, entries);
    setState(watch, 'updating');
  }
  schedule(cache);
  const ids = [...due.keys()];
  const generation = getSessionGeneration();
  for (let offset = 0; offset < ids.length; offset += 20) {
    if (!isCurrentSession(generation)) return;
    const batch = ids.slice(offset, offset + 20);
    try {
      const result = await api<Record<string, Poll>>(`/polls/results?${new URLSearchParams({ ids: batch.join(',') })}`);
      if (!isCurrentSession(generation)) return;
      const updates = new Map<string, Poll | undefined>();
      for (const id of batch) {
        const poll = result[id] && stampPoll(result[id]);
        for (const watch of due.get(id) ?? []) {
          if (poll && !poll.closed) {
            watch.deadline = Math.max(Date.now() + 100, poll.local_deadline ?? Date.now());
            setState(watch, 'waiting');
          }
        }
        updates.set(id, poll);
      }
      applyPolls(cache, updates);
    } catch {
      if (!isCurrentSession(generation)) return;
      for (const id of batch) for (const watch of due.get(id) ?? []) setState(watch, 'failed');
    }
  }
  schedule(cache);
}

export function watchPollDeadline(cache: QueryClient, element: Element, id: string, deadline: number, update: Watch['update']) {
  watches.set(element, { id, deadline, update, visible: !('IntersectionObserver' in window), state: 'waiting' });
  if ('IntersectionObserver' in window) {
    io ??= new IntersectionObserver(entries => {
      for (const entry of entries) {
        const watch = watches.get(entry.target);
        if (watch) watch.visible = entry.isIntersecting;
      }
      schedule(cache);
    });
    io.observe(element);
  }
  activity ??= onAppActivityChange(current => {
    active = current;
    if (active) {
      for (const watch of watches.values()) if (watch.state === 'failed') setState(watch, 'closed');
    }
    schedule(cache);
  });
  schedule(cache);
  return () => {
    watches.delete(element);
    io?.unobserve(element);
    if (watches.size === 0) {
      io?.disconnect();
      io = undefined;
      activity?.();
      activity = undefined;
      active = false;
    }
    schedule(cache);
  };
}

export function retryPollDeadline(cache: QueryClient, element: Element) {
  const watch = watches.get(element);
  if (watch?.state !== 'failed') return;
  setState(watch, 'closed');
  for (const other of watches.values()) if (other.visible && other.state === 'failed') setState(other, 'closed');
  schedule(cache);
}
