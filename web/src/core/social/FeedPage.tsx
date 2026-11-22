import { useNavigate, useSearchParams } from 'react-router-dom';
import { useFeed, type FeedMode } from './api';
import { PostCard } from './PostCard';
import { AppHeader, Banner, EmptyState, Icon, PostSkeleton, PrimaryButton, Screen, Segmented } from '@/shared/ui';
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
  const [params, setParams] = useSearchParams();
  const view = params.get('view');
  const mode: FeedMode = view === 'saved' || view === 'friends' ? view : '';
  const feed = useFeed(ready, mode);

  return (<>
    <Screen header={<AppHeader title="SruNal" leadingIcon="dynamic_feed" />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')}>{t('feedOutside')}</Banner></div> : null}

      <div className="mx-auto flex w-full max-w-[680px] flex-col gap-3 pt-3 md:gap-4 md:pt-5">
        {ready && <Segmented options={[{ value: '', label: t('feedAll') }, { value: 'friends', label: t('feedFriends') }, { value: 'saved', label: t('artSaved') }]}
          value={mode} onChange={next => setParams(next ? { view: next } : {})} />}
        {feed.isLoading ? <><PostSkeleton /><PostSkeleton /></> : null}
        {feed.isError && !feed.isFetchNextPageError ? (
          <Banner tone="danger" icon="error" title={t('error')} action={
            <button type="button" onClick={() => void feed.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>
          }>{t('retryConnection')}</Banner>
        ) : null}
        {ready && feed.data?.length === 0 ? (
          <div className="rounded-[22px] border border-line/70 bg-surface">
            <EmptyState icon={mode === 'saved' ? 'bookmark' : 'dynamic_feed'} title={t('empty')} text={t(mode === 'saved' ? 'feedSavedEmpty' : mode === 'friends' ? 'feedFriendsEmpty' : 'feedEmpty')} />
          </div>
        ) : null}
        {feed.data?.map((post) => <PostCard key={post.id} post={post} />)}
        {feed.isFetchNextPageError ? <p role="alert" className="text-body-secondary text-danger">{t('retryConnection')}</p> : null}
        {feed.hasNextPage ? <PrimaryButton full onClick={() => void feed.fetchNextPage()}
          disabled={feed.isFetching} progress={feed.isFetchingNextPage}>{feed.isFetchNextPageError ? t('retry') : t('loadMore')}</PrimaryButton> : null}
      </div>
    </Screen>

      {ready && mode !== 'saved' ? (
        <button
          type="button"
          onClick={() => navigate('/feed/new')}
          aria-label={t('createPost')}
          className="motion-tap fixed z-40 grid size-12 place-items-center rounded-2xl bg-btn text-btn-text shadow-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          style={{
            bottom: 'calc(var(--tabbar-space) + 1rem)',
            right: 'max(1rem, calc((100% - var(--rail-space) - 680px) / 2))',
          }}
        >
          <Icon name="add" size={25} />
        </button>
      ) : null}
  </>);
}
