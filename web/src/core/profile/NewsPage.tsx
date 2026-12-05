import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { validShareId } from '@/core/social/shareLinks';
import { ApiError, api } from '@/shared/api/client';
import { useI18n, type Lang } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { AppHeader, Banner, Card, EmptyState, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { newsCopy } from './newsCopy';

type Announcement = { id: string; title: string; body: string; published_at: string };

export function NewsPage() {
  const { lang } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  return <Screen header={<AppHeader title={newsCopy[lang].title} leadingIcon="notifications"
    onBack={() => navigate(id ? '/profile/news' : '/profile', { replace: true })} />} reading>
    <div className="grid gap-3 pt-3">{id ? <NewsDetail id={id} /> : <NewsList />}</div>
  </Screen>;
}

function AnnouncementContent({ item, lang }: { item: Announcement; lang: Lang }) {
  return <>
    <h2 className="text-headline-md [overflow-wrap:anywhere]">{item.title}</h2>
    <time className="text-caption text-ink-2" dateTime={item.published_at}>{formatDateTime(item.published_at, lang)}</time>
    <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{item.body}</p>
  </>;
}

function NewsDetail({ id }: { id: string }) {
  const { lang, t } = useI18n();
  const { me, status } = useSession();
  const valid = validShareId(id);
  const query = useQuery({
    queryKey: ['announcements', me?.id, id],
    queryFn: ({ signal }) => api<Announcement>(`/announcements/${id}`, { signal }),
    enabled: valid && status === 'ready',
    retry: false,
  });
  if (!valid || query.error instanceof ApiError && query.error.status === 404) {
    return <Banner tone="info" icon="info" title={t('postUnavailable')} />;
  }
  if (query.isError) return <Banner tone="danger" icon="error" title={t('error')}
    action={<SecondaryButton onClick={() => void query.refetch()}>{t('retry')}</SecondaryButton>} />;
  return query.data ? <Card className="gap-2 p-4"><AnnouncementContent item={query.data} lang={lang} /></Card>
    : <Skeleton className="h-40 rounded-xl" />;
}

function NewsList() {
  const { lang, t } = useI18n();
  const { me, status } = useSession();
  const query = useInfiniteQuery({
    queryKey: ['announcements', me?.id],
    queryFn: ({ signal, pageParam }) => api<{ items: Announcement[]; next: string }>(`/announcements?before=${pageParam}`, { signal }),
    initialPageParam: '',
    getNextPageParam: page => page.next || undefined,
    enabled: status === 'ready',
  });
  const items = query.data?.pages.flatMap(page => page.items) ?? [];
  return <>
    {query.isPending && <Skeleton className="h-40 rounded-xl" />}
    {query.isError && <Banner tone="danger" icon="error" title={t('error')}
      action={<SecondaryButton onClick={() => void (query.isFetchNextPageError ? query.fetchNextPage() : query.refetch())}>{t('retry')}</SecondaryButton>} />}
    {query.isSuccess && !items.length && <EmptyState icon="notifications" title={newsCopy[lang].empty} />}
    {items.map(item => <Card className="gap-2 p-4" key={item.id}>
      <Link to={`/profile/news/${item.id}`} className="grid gap-1 rounded-lg focus-visible:ring-2 focus-visible:ring-accent">
        <AnnouncementContent item={item} lang={lang} />
      </Link>
    </Card>)}
    {query.hasNextPage && !query.isError && <SecondaryButton disabled={query.isFetchingNextPage}
      onClick={() => void query.fetchNextPage()}>{t('loadMore')}</SecondaryButton>}
  </>;
}
