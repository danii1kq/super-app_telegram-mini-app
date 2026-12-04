import { lazy, Suspense, useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { usePost } from './api';
import { PostCard } from './PostCard';
import { useSession } from '@/app/session';
import { ApiError } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { AppHeader, Banner, PostSkeleton, Screen } from '@/shared/ui';

const Discussion = lazy(() => import('./Discussion').then(module => ({ default: module.Discussion })));
const PhotoViewer = lazy(() => import('./PhotoViewer').then(module => ({ default: module.PhotoViewer })));
const DiscussionWatch = lazy(() => import('./DiscussionWatch').then(module => ({ default: module.DiscussionWatch })));

export function PostPage() {
  const { id = '' } = useParams();
  const t = useT();
  const navigate = useNavigate();
  const { hash, state } = useLocation();
  const view = state?.feedView;
  const params = new URLSearchParams();
  if (view === 'saved' || view === 'friends') params.set('view', view);
  if (typeof state?.feedQuery === 'string' && state.feedQuery) params.set('q', state.feedQuery);
  const feedPath = params.size ? `/feed?${params}` : '/feed';
  const backPath = state?.fromDiscussions === true ? `/profile/activity?tab=discussions${state.discussionUnread === false ? '&all=1' : ''}`
    : state?.fromToday === true ? '/today' : feedPath;
  const back = (replace = false) => navigate(backPath, { replace, state: { fromToday: state?.discussionToday === true } });
  const { status } = useSession();
  const post = usePost(id, status === 'ready');
  const unavailable = post.error instanceof ApiError && [403, 404, 410].includes(post.error.status);
  const data = unavailable ? undefined : post.data;
  const [viewer, setViewer] = useState(false);

  useEffect(() => {
    if (!data || !hash) return;
    const frame = requestAnimationFrame(() => document.getElementById(`comments-${id}`)?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [id, hash, data?.id]);

  return <Screen header={<AppHeader title={t('postTitle')} onBack={() => back()} />} bottomSpace reading>
    <div className="pt-3">
      {status === 'outside' ? <Banner tone="warning" icon="info" title={t('openInTelegram')} /> : null}
      {post.isLoading ? <div role="status" aria-label={t('loading')}><PostSkeleton /></div> : null}
      {post.isError && !data ? <Banner tone="danger" icon="error" title={t('postUnavailable')} action={<button type="button" onClick={() => void post.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
      {data && status === 'ready' ? <>
        <PostCard key={data.id} post={data} detail onDeleted={() => back(true)} onOpenPhoto={() => setViewer(true)} />
        {viewer && data.attachment ? <Suspense fallback={null}>
          <PhotoViewer photos={[data.attachment]} index={0} retention={data.audience === 'public' ? 'public' : 'restricted'} onClose={() => setViewer(false)} />
        </Suspense> : null}
        <section id={`comments-${id}`} aria-label={t('commentsTitle')} className="mt-3 scroll-mt-20 border-t border-line pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <h2 className="text-body-strong text-ink">{t('commentsTitle')}</h2>
            <Suspense fallback={null}><DiscussionWatch key={id} postId={id} /></Suspense>
          </div>
          <Suspense fallback={<div role="status" aria-label={t('loading')} />}>
            <Discussion key={id} source="feed" postId={id} markWatched={state?.fromDiscussions === true} />
          </Suspense>
        </section>
      </> : null}
    </div>
  </Screen>;
}
