import { lazy, Suspense, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import type { Post } from './api';
import { useDeletePost, useSavePost, useToggleReaction } from './mutations';
import { usePostView } from './usePostView';
import { PostAttachment } from './PostAttachment';
import { ShareButton } from './ShareButton';
import { useAvatar, useAvatarNearScreen } from './useAvatar';

import { Avatar, Card, Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n, useT } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { useSession } from '@/app/session';
import { showConfirm } from '@/shared/telegram/sdk';

const PostEditForm = lazy(() => import('./PostEditForm').then(module => ({ default: module.PostEditForm })));
const ReportButton = lazy(() => import('@/core/moderation/ReportButton').then(module => ({ default: module.ReportButton })));
const PostReminderButton = lazy(() => import('@/core/today/PostReminder').then(module => ({ default: module.PostReminderButton })));
const CollectionAction = lazy(() => import('@/core/collections/CollectionAction').then(module => ({ default: module.CollectionAction })));

export function PostCard({ post, detail = false, onDeleted, onOpenPhoto }: { post: Post; detail?: boolean; onDeleted?: () => void; onOpenPhoto?: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const feedParams = location.pathname === '/feed' ? new URLSearchParams(location.search) : null;
  const linkState = feedParams ? { feedView: feedParams.get('view'), feedQuery: feedParams.get('q') } : location.state;
  const { lang } = useI18n();
  const { me, status } = useSession();
  const feedback = useFeedback();
  const reaction = useToggleReaction();
  const save = useSavePost(post.id);
  const deletion = useDeletePost(() => { feedback(t('postDeleted')); onDeleted?.(); });
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const ownPost = detail && post.author_id === me?.id;
  const view = usePostView(post.id, me?.id ?? '', status === 'ready' && post.author_id !== me?.id);
  const near = useAvatarNearScreen(view);
  const avatar = useAvatar(post.author_id, status === 'ready' && (detail || near));

  const remove = async () => {
    if (confirming || deletion.isPending) return;
    setConfirming(true);
    try {
      if (await showConfirm(t('confirmDeletePost'))) {
        deletion.mutate(post.id, {
          onError: () => feedback(t('postDeleteFailed'), 'error'),
        });
      }
    } finally { setConfirming(false); }
  };

  return (
    <article ref={view} className="relative">
    <Card className="rounded-[22px] border border-line/70 p-4 md:p-5">
      {!detail ? <Link to={`/posts/${post.id}`} state={linkState} aria-label={`${t('postOpen')}: ${post.author_name}`}
        className="absolute inset-0 z-0 rounded-[22px] outline-none focus-visible:ring-2 focus-visible:ring-accent" /> : null}
      <div className="flex items-center gap-3">
        <Link to={`/people/${post.author_id}`} className="relative z-10 flex min-w-0 items-center gap-2.5 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <Avatar photoUrl={avatar} name={post.author_name} size={40} />
          <div className="flex min-w-0 flex-col">
            <span className="text-body-strong text-ink [overflow-wrap:anywhere]">{post.author_name}</span>
            <span className="text-caption text-ink-2">
              <time dateTime={post.created_at}>{formatDateTime(post.created_at, lang)}</time>
              {post.edited_at ? <> · {t('postEdited')}</> : null}
            </span>
          </div>
        </Link>
        <div className="ml-auto flex shrink-0 items-center">
          {detail && me ? <Suspense fallback={null}><PostReminderButton source="feed" postId={post.id} /></Suspense> : null}
          {ownPost ? <>
          <button type="button" onClick={() => setEditing(true)} disabled={editing || deletion.isPending}
            aria-label={t('editPost')} className="relative z-10 grid size-11 place-items-center text-ink-2 disabled:opacity-50">
            <Icon name="edit" size={20} />
          </button>
          <button type="button" onClick={() => void remove()}
            disabled={editing || confirming || deletion.isPending} aria-label={t('delete')}
            className="relative z-10 -mr-2 flex size-11 items-center justify-center text-ink-2 disabled:opacity-50">
            <Icon name="delete_outline" size={20} />
          </button></> : detail ? (
            <Suspense fallback={null}><ReportButton kind="post" targetId={post.id} targetName={post.author_name} compact /></Suspense>
          ) : null}
        </div>
      </div>
      {ownPost && editing ? <Suspense fallback={<span>{post.body}</span>}><PostEditForm post={post} close={() => setEditing(false)} /></Suspense> : post.body ? (
        <p className="whitespace-pre-wrap break-words pt-3 text-body-lg leading-relaxed text-ink [overflow-wrap:anywhere]">{post.body}</p>
      ) : null}
      {post.attachment ? <PostAttachment attachment={post.attachment} onOpen={detail ? onOpenPhoto : () => navigate(`/posts/${post.id}`, { state: linkState })} /> : null}
      <div className="mt-3 -mb-1 flex flex-wrap items-center gap-1 border-t border-line/70 pt-2">
        <button type="button" disabled={reaction.isPending} aria-pressed={post.liked_by_me}
          aria-label={`${post.liked_by_me ? t('unlike') : t('like')}: ${post.likes}`}
          onClick={() => reaction.mutate(post.id, { onError: () => feedback(t('saveFailed'), 'error') })}
          className={`relative z-10 flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl px-2.5 text-body-secondary tabular-nums hover:bg-neutral-soft/60 disabled:opacity-50 ${post.liked_by_me ? 'bg-accent-soft text-accent' : 'text-ink-2'}`}>
          <Icon name="favorite" size={20} filled={post.liked_by_me} />{post.likes}
        </button>
        <Link to={`${detail ? '' : `/posts/${post.id}`}#comments-${post.id}`} state={linkState} aria-label={`${t('commentsTitle')}: ${post.comments}`}
          className="relative z-10 flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl px-2.5 text-body-secondary tabular-nums text-ink-2 hover:bg-neutral-soft/60">
          <Icon name="chat_bubble" size={20} />{post.comments}
        </Link>
        {me ? <ShareButton payload={`feed_post_${post.id}`} shares={post.shares ?? 0} /> : null}
        {me ? <button type="button" aria-pressed={post.saved === true} aria-label={t(post.saved ? 'artUnsave' : 'artSave')}
          disabled={save.isPending} onClick={() => save.mutate(!post.saved, { onError: () => feedback(t('saveFailed'), 'error') })}
          className="relative z-10 flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-2 hover:bg-neutral-soft/60 aria-pressed:text-accent disabled:opacity-50">
          <Icon name="bookmark" size={20} filled={post.saved} />
        </button> : null}
        {detail && me && <Suspense fallback={null}>
          <CollectionAction owner={me.id} item={{ source: 'feed', id: post.id }} saved={post.saved}
            disabled={save.isPending} onSave={() => save.mutateAsync(true)} />
        </Suspense>}
        <span className="ml-auto flex items-center gap-1 text-caption tabular-nums text-ink-2" aria-label={`${t('postViews')}: ${post.views}`} title={t('postViews')}>
          <Icon name="visibility" size={17} />{post.views}
        </span>
      </div>
    </Card>
    </article>
  );
}
