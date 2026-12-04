import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { Banner, Card, EmptyState, Row, SecondaryButton, Segmented, Skeleton } from '@/shared/ui';

type Entry = { post_id: string; author: string; excerpt: string; first_unread_id?: string };
type Page = { items: Entry[]; next_before: string | null };

export default function WatchedDiscussions({ unread, onFilter, fromToday }: {
  unread: boolean;
  onFilter: (unread: boolean) => void;
  fromToday: boolean;
}) {
  const t = useT();
  const { me } = useSession();
  const navigate = useNavigate();
  const data = useInfiniteQuery({
    queryKey: ['watched-discussions', me?.id, unread],
    queryFn: ({ pageParam, signal }) => api<Page>(`/me/discussions?${new URLSearchParams({ before: pageParam, unread: unread ? '1' : '0' })}`, { signal }),
    enabled: !!me,
    initialPageParam: '',
    getNextPageParam: page => page.next_before ?? undefined,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const items = data.data?.pages.flatMap(page => page.items) ?? [];
  return <>
    <Segmented options={[{ value: 'new', label: t('discussionNew') }, { value: 'all', label: t('feedAll') }]}
      value={unread ? 'new' : 'all'} onChange={value => onFilter(value === 'new')} />
    {data.isPending && <Skeleton className="h-24 rounded-xl" />}
    {data.isError && !data.isFetchNextPageError ? <Banner tone="danger" icon="error" title={t('error')}
      action={<button type="button" onClick={() => void data.refetch()}>{t('retry')}</button>} /> : null}
    {data.isSuccess && !items.length && <EmptyState icon="forum" title={t(unread ? 'discussionNoNew' : 'discussionEmpty')} />}
    {items.map(item => <Card key={item.post_id}>
      <Row icon="forum" title={item.excerpt || item.author} subtitle={item.excerpt ? item.author : undefined}
        value={item.first_unread_id ? <span className="text-accent">{t('discussionNew')}</span> : undefined}
        onClick={() => navigate(`/posts/${item.post_id}${item.first_unread_id ? `?comment=${item.first_unread_id}` : ''}`,
          { state: { fromDiscussions: true, discussionUnread: unread, discussionToday: fromToday } })} />
    </Card>)}
    {data.hasNextPage && <SecondaryButton full disabled={data.isFetching} onClick={() => void data.fetchNextPage()}>
      {t(data.isFetchNextPageError ? 'retry' : 'loadMore')}
    </SecondaryButton>}
  </>;
}
