import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Post } from './api';
import { useDeletePost, useToggleReaction } from './mutations';
import { usePostView } from './usePostView';
import { PostAttachment } from './PostAttachment';
import { useAvatar } from './useAvatar';

import { Avatar, Card, Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n, useT } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';
import { useSession } from '@/app/session';
import { showConfirm } from '@/shared/telegram/sdk';
import { ReportButton } from '@/core/moderation/ReportButton';

export function PostCard({ post, detail = false, onDeleted, onOpenPhoto }: { post: Post; detail?: boolean; onDeleted?: () => void; onOpenPhoto?: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const { lang } = useI18n();
  const { me, status } = useSession();
  const feedback = useFeedback();
  const reaction = useToggleReaction();
  const deletion = useDeletePost(() => { feedback(t('postDeleted')); onDeleted?.(); });
  const [confirming, setConfirming] = useState(false);
  const view = usePostView(post.id, me?.id ?? '', status === 'ready' && post.author_id !== me?.id);
  const avatar = useAvatar(post.author_id, status === 'ready');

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
    <Card className="rounded-[24px] border border-line/80 p-4 shadow-sm shadow-ink/5 md:p-5">
      {!detail ? <Link to={`/posts/${post.id}`} aria-label={`${t('postOpen')}: ${post.author_name}`}
        className="absolute inset-0 z-0 rounded-[24px] outline-none focus-visible:ring-2 focus-visible:ring-accent" /> : null}
      <div className="flex items-center gap-3">
        <Link to={`/people/${post.author_id}`} className="relative z-10 flex min-h-11 min-w-0 items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <span className="shrink-0 rounded-full ring-2 ring-accent-soft"><Avatar photoUrl={avatar} name={post.author_name} size={42} /></span>
          <div className="flex min-w-0 flex-col">
            <span className="text-body-strong text-ink [overflow-wrap:anywhere]">{post.author_name}</span>
            <time dateTime={post.created_at} className="text-caption text-ink-2">{formatDateTime(post.created_at, lang)}</time>
          </div>
        </Link>
        <div className="ml-auto flex shrink-0 items-center">
          {detail && post.author_id === me?.id ? <button type="button" onClick={() => void remove()}
            disabled={confirming || deletion.isPending} aria-label={t('delete')}
            className="relative z-10 flex size-11 items-center justify-center rounded-xl bg-neutral-soft/60 text-ink-2 disabled:opacity-50">
            <Icon name="delete_outline" size={20} />
          </button> : detail ? (
            <ReportButton kind="post" targetId={post.id} targetName={post.author_name} compact />
          ) : null}
        </div>
      </div>
      {post.body ? <p className="whitespace-pre-wrap break-words pt-4 text-body-lg leading-relaxed text-ink [overflow-wrap:anywhere]">{post.body}</p> : null}
      {post.attachment ? <PostAttachment attachment={post.attachment} onOpen={detail ? onOpenPhoto : () => navigate(`/posts/${post.id}`)} /> : null}
      <div className="mt-4 flex items-center gap-1 rounded-2xl bg-neutral-soft/70 p-1 pr-3">
        <button type="button" disabled={reaction.isPending} aria-pressed={post.liked_by_me}
          aria-label={`${post.liked_by_me ? t('unlike') : t('like')}: ${post.likes}`}
          onClick={() => reaction.mutate(post.id, { onError: () => feedback(t('saveFailed'), 'error') })}
          className={`relative z-10 flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl px-2.5 text-body-secondary tabular-nums hover:bg-accent-soft disabled:opacity-50 ${post.liked_by_me ? 'bg-accent-soft text-accent' : 'text-ink-2'}`}>
          <Icon name="favorite" size={20} filled={post.liked_by_me} />{post.likes}
        </button>
        <Link to={`${detail ? '' : `/posts/${post.id}`}#comments-${post.id}`} aria-label={`${t('commentsTitle')}: ${post.comments}`}
          className="relative z-10 flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl px-2.5 text-body-secondary tabular-nums text-ink-2 hover:bg-accent-soft">
          <Icon name="chat_bubble" size={20} />{post.comments}
        </Link>
        <span className="ml-auto flex items-center gap-1 text-caption tabular-nums text-ink-2" aria-label={`${t('postViews')}: ${post.views}`} title={t('postViews')}>
          <Icon name="visibility" size={17} />{post.views}
        </span>
      </div>
    </Card>
    </article>
  );
}
