import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { AppHeader, Banner, Card, EmptyState, Hairline, Row, Screen, SecondaryButton, Skeleton } from '@/shared/ui';

type Summary = { unread: number; bot_enabled: boolean; activity_bot_enabled: boolean };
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

function destination(item: Entry): string {
  switch (item.kind) {
    case 'feed_reply': return `/posts/${item.related_id}?comment=${item.target_id}`;
    case 'art_reply': return `/apps/art/post/${item.related_id}?comment=${item.target_id}`;
    case 'friend_request': return `/people/${item.target_id}`;
    case 'appeal_decision': return `/profile/moderation?appeal=${item.target_id}`;
  }
}

export function ActivityPage() {
  const { me } = useSession();
  const { t, lang } = useI18n();
  const navigate = useNavigate();
  const cache = useQueryClient();
  const history = useInfiniteQuery({
    queryKey: ['activity', me?.id, 'history'],
    queryFn: ({ pageParam, signal }) => api<Page>(`/me/activity?before=${pageParam}`, { signal }),
    initialPageParam: '',
    getNextPageParam: page => page.next || undefined,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const read = useMutation({
    mutationFn: (id: string) => api<void>(`/me/activity/${id}/read`, { method: 'POST' }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ['activity', me?.id] }),
  });
  const items = history.data?.pages.flatMap(page => page.items ?? []) ?? [];
  return <Screen header={<AppHeader title={t('activityTitle')} leadingIcon="notifications" onBack={() => navigate('/profile')} />} bottomSpace>
    <section className="mx-auto flex w-full max-w-[680px] flex-col gap-3 pt-4">
      {history.isPending && <Skeleton className="h-28 rounded-xl" />}
      {history.isError && !history.isFetchNextPageError && <Banner tone="danger" icon="error" title={t('error')}
        action={<button type="button" onClick={() => void history.refetch()}>{t('retry')}</button>} />}
      {history.isSuccess && !items.length && <EmptyState icon="inbox" title={t('activityEmpty')} />}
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
    </section>
  </Screen>;
}
