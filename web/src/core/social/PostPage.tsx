import { useEffect, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { usePost } from './api';
import { PostCard } from './PostCard';
import { CommentThread } from './CommentThread';
import { PhotoViewer } from './PhotoViewer';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { AppHeader, Banner, Screen, Skeleton } from '@/shared/ui';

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
  const backPath = state?.fromToday === true ? '/today' : feedPath;
  const back = (replace = false) => {
    if (state?.fromCollections === true && window.history.state?.idx > 0) navigate(-1);
    else navigate(backPath, { replace });
  };
  const { status } = useSession();
  const post = usePost(id, status === 'ready');
  const [viewer, setViewer] = useState(false);

  useEffect(() => {
    if (!post.data || !hash) return;
    const frame = requestAnimationFrame(() => document.getElementById(`comments-${id}`)?.scrollIntoView({ block: 'start' }));
    return () => cancelAnimationFrame(frame);
  }, [id, hash, post.data?.id]);

  return <Screen header={<AppHeader title={t('postTitle')} onBack={() => back()} />} bottomSpace reading>
    <div className="pt-3">
      {status === 'outside' ? <Banner tone="warning" icon="info" title={t('openInTelegram')} /> : null}
      {post.isLoading ? <Skeleton className="h-48 w-full" /> : null}
      {post.isError ? <Banner tone="danger" icon="error" title={t('postUnavailable')} action={<button type="button" onClick={() => void post.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /> : null}
      {post.data && !post.isError && status === 'ready' ? <>
        <PostCard key={post.data.id} post={post.data} detail onDeleted={() => back(true)} onOpenPhoto={() => setViewer(true)} />
        {viewer && post.data.attachment ? <PhotoViewer photos={[post.data.attachment]} index={0} onClose={() => setViewer(false)} /> : null}
        <CommentThread key={id} postId={id} enabled />
      </> : null}
    </div>
  </Screen>;
}
