import { useNavigate, useSearchParams } from 'react-router-dom';
import { useFeed, type FeedMode } from './api';
import { PostCard } from './PostCard';
import { AppHeader, Banner, Card, EmptyState, Icon, PostSkeleton, PrimaryButton, Screen, Segmented } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import { useSession } from '@/app/session';

export function FeedPage() {
  const t = useT();
  const navigate = useNavigate();
  const { status } = useSession();
  const ready = status === 'ready';
  const [params, setParams] = useSearchParams();
  const mode: FeedMode = params.get('view') === 'saved' ? 'saved' : '';
  const feed = useFeed(ready, mode);
  const compose = () => navigate('/feed/new');

  return (<>
    <Screen header={<AppHeader title="SruNal" leadingIcon="dynamic_feed" />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')}>{t('feedOutside')}</Banner></div> : null}

      <section aria-labelledby="feed-title" className="mx-auto flex w-full max-w-[680px] flex-col gap-3 pt-5 md:gap-4 md:pt-7">
        <h2 id="feed-title" className="text-[clamp(1.75rem,6vw,2.25rem)] leading-[1.1] font-bold tracking-[-0.055em] text-ink">{t('feed')}</h2>
        {ready && <Segmented options={[{ value: '', label: t('feedAll') }, { value: 'saved', label: t('artSaved') }]}
          value={mode} onChange={next => setParams(next ? { view: next } : {})} />}
        {feed.isLoading ? <><PostSkeleton /><PostSkeleton /></> : null}
        {feed.isError && !feed.isFetchNextPageError ? (
          <Banner tone="danger" icon="error" title={t('error')} action={
            <button type="button" onClick={() => void feed.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>
          }>{t('retryConnection')}</Banner>
        ) : null}
        {ready && feed.data?.length === 0 ? (
          <Card className="rounded-[20px] border border-line shadow-sm shadow-ink/5">
            <EmptyState icon={mode === 'saved' ? 'bookmark' : 'dynamic_feed'} title={t('empty')} text={t(mode === 'saved' ? 'feedSavedEmpty' : 'feedEmpty')}
              action={mode === 'saved' ? undefined : (
                <PrimaryButton onClick={compose}><Icon name="add" size={20} />{t('createPost')}</PrimaryButton>
              )} />
          </Card>
        ) : null}
        {feed.data?.map((post) => <PostCard key={post.id} post={post} />)}
        {feed.isFetchNextPageError ? <p role="alert" className="text-body-secondary text-danger">{t('retryConnection')}</p> : null}
        {feed.hasNextPage ? <PrimaryButton full onClick={() => void feed.fetchNextPage()}
          disabled={feed.isFetching} progress={feed.isFetchingNextPage}>{feed.isFetchNextPageError ? t('retry') : t('loadMore')}</PrimaryButton> : null}
      </section>
    </Screen>

      {ready && mode !== 'saved' ? (
        <button
          type="button"
          onClick={compose}
          aria-label={t('createPost')}
          className="motion-tap fixed right-[max(1rem,calc((100%_-_480px)/2_+_1rem))] bottom-[calc(var(--tabbar-space)_+_1rem)] z-40 grid size-14 place-items-center rounded-[20px] bg-btn text-btn-text shadow-lg shadow-btn/25 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent md:right-[max(1rem,calc((100%_-_var(--rail-space,0px)_-_680px)/2))]"
        >
          <Icon name="add" size={25} />
        </button>
      ) : null}
  </>);
}
