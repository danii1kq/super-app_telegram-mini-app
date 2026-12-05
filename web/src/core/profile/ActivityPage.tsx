import { lazy, Suspense, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { AppHeader, Banner, Card, EmptyState, Hairline, Row, Screen, SecondaryButton, Segmented, Skeleton } from '@/shared/ui';

import { useFeedback } from '@/shared/ui/toast';

export type QuietHours = { enabled: boolean; start: number | null; end: number | null; timezone: string };
type Summary = { unread: number; bot_enabled: boolean; activity_bot_enabled: boolean; bot_chat_available?: boolean; news_bot_enabled?: boolean; quiet_hours?: QuietHours };
export function useActivitySummary() {
  const { me, status } = useSession();
  return useQuery({
    queryKey: ['activity', me?.id, 'summary'],
    queryFn: ({ signal }) => api<Summary>('/me/activity/summary', { signal }),
    enabled: status === 'ready',
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}

type Kind = 'feed_reply' | 'art_reply' | 'friend_request' | 'appeal_decision';
type Entry = { id: string; kind: Kind; target_id: string; related_id: string; created_at: string; read_at: string | null };
type Page = { items: Entry[]; next: string };

const titles = {
  feed_reply: 'activityFeedReply',
  art_reply: 'activityArtReply',
  friend_request: 'friendIncoming',
  appeal_decision: 'activityAppeal',
} as const;
const icons = { feed_reply: 'chat_bubble', art_reply: 'palette', friend_request: 'group_add', appeal_decision: 'shield' } as const;
const WatchedDiscussions = lazy(() => import('./WatchedDiscussions'));

function destination(item: Entry): string {
  switch (item.kind) {
    case 'feed_reply': return `/posts/${item.related_id}?comment=${item.target_id}`;
    case 'art_reply': return `/apps/art/post/${item.related_id}?comment=${item.target_id}`;
    case 'friend_request': return `/people/${item.target_id}`;
    case 'appeal_decision': return `/profile/moderation?appeal=${item.target_id}`;
  }
}

export function ActivityPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { state } = useLocation();
  const [params, setParams] = useSearchParams();
  const discussions = params.get('tab') === 'discussions';
  return <Screen header={<AppHeader title={t('activityTitle')} leadingIcon="notifications" onBack={() => navigate(state?.fromToday ? '/today' : '/profile')} />} bottomSpace>
    <section className="mx-auto flex w-full max-w-[680px] flex-col gap-3 pt-4">
      <Segmented options={[{ value: 'history', label: t('activityTitle') }, { value: 'discussions', label: t('discussionsTitle') }]}
        value={discussions ? 'discussions' : 'history'} onChange={value => {
          setParams(value === 'discussions' ? { tab: value } : {}, { replace: true, state });
        }} />
      {discussions ? <Suspense fallback={<Skeleton className="h-24 rounded-xl" />}>
        <WatchedDiscussions fromToday={state?.fromToday === true} unread={params.get('all') !== '1'}
          onFilter={unread => setParams(unread ? { tab: 'discussions' } : { tab: 'discussions', all: '1' }, { replace: true, state })} />
      </Suspense> : <ActivityHistory />}
    </section>
  </Screen>;
}

function ActivityHistory() {
  const { me } = useSession();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const cache = useQueryClient();
  const feedback = useFeedback();
  const summary = useActivitySummary();
  const [mode, setMode] = useState<'all' | 'unread'>(() => params.get('unread') === '1' ? 'unread' : 'all');
  const history = useInfiniteQuery({
    queryKey: ['activity', me?.id, 'history', mode],
    queryFn: ({ pageParam, signal }) => api<Page>(`/me/activity?before=${pageParam}&unread=${mode === 'unread' ? 1 : 0}`, { signal }),
    initialPageParam: '',
    getNextPageParam: page => page.next || undefined,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const read = useMutation({
    mutationFn: (id: string) => api<void>(`/me/activity/${id}/read`, { method: 'POST' }),
    onSuccess: () => Promise.all([cache.invalidateQueries({ queryKey: ['activity', me?.id] }), cache.invalidateQueries({ queryKey: ['today'] })]),
  });
  const readAll = useMutation({
    mutationFn: () => api<void>('/me/activity/read-all', { method: 'POST' }),
    onSuccess: () => Promise.all([cache.invalidateQueries({ queryKey: ['activity', me?.id] }), cache.invalidateQueries({ queryKey: ['today'] })]),
    onError: () => feedback(t('saveFailed'), 'error'),
  });
  const items = history.data?.pages.flatMap(page => page.items ?? []) ?? [];
  return <>
      <Segmented options={[{ value: 'all', label: t('feedAll') }, { value: 'unread', label: t('activityUnreadFilter') }]}
        value={mode} onChange={setMode} />
      {!!summary.data?.unread && <SecondaryButton disabled={readAll.isPending} onClick={() => readAll.mutate()}>
        {t('activityReadAll')}
      </SecondaryButton>}
      {history.isPending && <Skeleton className="h-28 rounded-xl" />}
      {history.isError && !history.isFetchNextPageError && <Banner tone="danger" icon="error" title={t('error')}
        action={<button type="button" onClick={() => void history.refetch()}>{t('retry')}</button>} />}
      {history.isSuccess && !items.length && <EmptyState icon="inbox" title={t(mode === 'unread' ? 'activityNoUnread' : 'activityEmpty')} />}
      {!!items.length && <Card>{items.map((item, index) => <div key={item.id}>
        {index > 0 && <Hairline />}
        <Row icon={icons[item.kind]} title={t(titles[item.kind])} subtitle={formatDateTime(item.created_at, lang)}
          value={item.read_at ? undefined : <span className="font-semibold text-accent">{t('activityUnread')}</span>}
          onClick={() => {
            if (!item.read_at) read.mutate(item.id);
            navigate(destination(item));
          }} />
      </div>)}</Card>}
      {history.hasNextPage && <SecondaryButton full disabled={history.isFetching} onClick={() => void history.fetchNextPage()}>
        {t(history.isFetchNextPageError ? 'retry' : 'loadMore')}
      </SecondaryButton>}
  </>;
}
