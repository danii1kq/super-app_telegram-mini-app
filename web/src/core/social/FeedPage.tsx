import { useNavigate } from 'react-router-dom';
import { useFeed } from './api';
import { PostCard } from './PostCard';
import { AppHeader, Banner, EmptyState, Icon, PrimaryButton, Screen, Skeleton } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import { useSession } from '@/app/session';

/**
 * The feed.
 *
 * Composing lives behind the floating button, not in a card on top: the first
 * screen belongs to posts. The button sits above the tab bar, and its offset
 * comes from --tabbar-space, so a taller bar or a bigger safe area never covers
 * the last card.
 */
export function FeedPage() {
  const t = useT();
  const navigate = useNavigate();
  const { status } = useSession();
  const ready = status === 'ready';
  const feed = useFeed(ready);

  return (
    <Screen header={<AppHeader title="SruNal" leadingIcon="dynamic_feed" trailing={
      <button type="button" onClick={() => void feed.refetch()} disabled={!ready || feed.isFetching}
        aria-label={t('refresh')} className="flex size-11 items-center justify-center text-accent disabled:opacity-40">
        <Icon name="refresh" size={22} />
      </button>
    } />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')}>{t('feedOutside')}</Banner></div> : null}

      <div className="flex flex-col gap-3 pt-2">
        {feed.isLoading ? <><Skeleton className="h-28 w-full" /><Skeleton className="h-28 w-full" /></> : null}
        {feed.isError && !feed.isFetchNextPageError ? (
          <Banner tone="danger" icon="error" title={t('error')} action={
            <button type="button" onClick={() => void feed.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>
          }>{t('retryConnection')}</Banner>
        ) : null}
        {ready && feed.data?.length === 0 ? <EmptyState icon="dynamic_feed" title={t('empty')} text={t('feedEmpty')} /> : null}
        {feed.data?.map((post) => <PostCard key={post.id} post={post} />)}
        {feed.isFetchNextPageError ? <p role="alert" className="text-body-secondary text-danger">{t('retryConnection')}</p> : null}
        {feed.hasNextPage ? <PrimaryButton full onClick={() => void feed.fetchNextPage()}
          disabled={feed.isFetching} progress={feed.isFetchingNextPage}>{feed.isFetchNextPageError ? t('retry') : t('loadMore')}</PrimaryButton> : null}
      </div>

      {ready ? (
        <button
          type="button"
          onClick={() => navigate('/feed/new')}
          aria-label={t('createPost')}
          title={t('createPost')}
          className="fixed right-4 z-40 flex size-14 items-center justify-center rounded-full bg-accent text-white shadow-[0_6px_20px_rgba(0,0,0,0.22)] transition active:scale-95"
          style={{ bottom: 'calc(var(--tabbar-space) + 1rem)' }}
        >
          <Icon name="add" size={28} />
        </button>
      ) : null}
    </Screen>
  );
}