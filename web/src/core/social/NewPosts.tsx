import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { focusManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTabMemory } from '@/app/tabMemory';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { feedOptions, feedPage, type FeedPageData } from './api';

const interval = 45_000;
const subscribeFocus = focusManager.subscribe.bind(focusManager);
const isFocused = focusManager.isFocused.bind(focusManager);

export function NewPosts({ mode, through }: { mode: '' | 'friends'; through: string }) {
  const cache = useQueryClient();
  const memory = useTabMemory();
  const t = useT();
  const [watching, setWatching] = useState(() => memory?.checkedFeeds.has(mode) ?? false);
  const active = useSyncExternalStore(subscribeFocus, isFocused);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController>(undefined);
  const probe = useQuery({
    queryKey: ['social', 'new-posts', mode, through],
    queryFn: ({ signal }) => api<{ count: number }>(`/feed/new?${new URLSearchParams({ mode, after: through })}`, { signal }),
    enabled: watching && active,
    refetchOnWindowFocus: 'always',
    refetchInterval: interval,
    gcTime: interval,
    retry: false,
  });
  const { refetch } = probe;
  useEffect(() => {
    memory?.checkedFeeds.add(mode);
    const timer = window.setTimeout(() => setWatching(true), interval);
    const refresh = () => { if (focusManager.isFocused()) void refetch(); };
    window.addEventListener('srunal:refresh-feed', refresh);
    return () => {
      window.clearTimeout(timer);
      request.current?.abort();
      window.removeEventListener('srunal:refresh-feed', refresh);
    };
  }, [memory, mode, refetch]);
  const count = probe.data?.count ?? 0;
  const showLatest = async () => {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const page = await feedPage(mode, '', '', undefined, controller.signal);
      const { queryKey } = feedOptions(mode);
      await cache.cancelQueries({ queryKey, exact: true });
      if (controller.signal.aborted) return;
      const next: FeedPageData = { ...page, through: page.posts[0]?.id ?? '0' };
      cache.setQueryData(queryKey, { pages: [next], pageParams: [''] });
      if (next.through === through) void refetch();
      window.scrollTo({ top: 0, behavior: 'instant' });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) {
        request.current = undefined;
        setBusy(false);
      }
    }
  };
  if (!count && !failed && !busy) return null;
  return <div className="pointer-events-none fixed inset-e-0 start-[var(--rail-space)] top-[calc(var(--safe-top)+4rem)] z-40 flex justify-center">
    <div className="pointer-events-auto rounded-xl border border-line bg-surface px-1 shadow-md">
      <button type="button" onClick={() => void showLatest()} disabled={busy}
        className="min-h-11 rounded-lg px-4 text-body-secondary-strong text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60">
        {busy ? t('loading') : failed ? t('feedNewRetry') : `${t('feedNewShow')} · ${count > 100 ? '100+' : count}`}
      </button>
    </div>
  </div>;
}
