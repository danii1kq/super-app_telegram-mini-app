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

const postAction = 'motion-tap relative z-10 flex min-h-11 min-w-11 items-center gap-1.5 rounded-xl px-2.5 text-body-secondary-strong tabular-nums focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent';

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
    <Card className="rounded-[20px] border border-line px-4 pt-4 pb-2 shadow-sm shadow-ink/5 md:px-5 md:pt-5">
      {!detail ? <Link to={`/posts/${post.id}`} aria-label={`${t('postOpen')}: ${post.author_name}`}
        className="absolute inset-0 z-0 rounded-[20px] outline-none focus-visible:ring-2 focus-visible:ring-accent" /> : null}
      <div className="flex items-center gap-3">
        <Link to={`/people/${post.author_id}`} className="relative z-10 flex min-h-11 min-w-0 items-center gap-3 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-accent">
          <span className="shrink-0 rounded-full ring-1 ring-line"><Avatar photoUrl={avatar} name={post.author_name} size={42} /></span>
          <div className="flex min-w-0 flex-col">
            <span className="text-body-strong text-ink [overflow-wrap:anywhere]">{post.author_name}</span>
            <time dateTime={post.created_at} className="text-caption text-ink-2">{formatDateTime(post.created_at, lang)}</time>
          </div>
        </Link>
        <div className="ml-auto flex shrink-0 items-center">
          {detail && post.author_id === me?.id ? <button type="button" onClick={() => void remove()}
            disabled={confirming || deletion.isPending} aria-label={t('delete')}
            className={`${postAction} justify-center bg-neutral-soft text-ink-2 disabled:opacity-50`}>
            <Icon name="delete_outline" size={20} />
          </button> : detail ? (
            <ReportButton kind="post" targetId={post.id} targetName={post.author_name} compact />
          ) : null}
        </div>
      </div>
      {post.body ? <p className="whitespace-pre-wrap pt-3 text-body-lg leading-relaxed text-ink [overflow-wrap:anywhere]">{post.body}</p> : null}
      {post.attachment ? <PostAttachment attachment={post.attachment} onOpen={detail ? onOpenPhoto : () => navigate(`/posts/${post.id}`)} /> : null}
      <footer className="mt-3.5 flex items-center gap-1.5 border-t border-line pt-1.5">
        <button type="button" disabled={reaction.isPending} aria-pressed={post.liked_by_me}
          aria-label={`${post.liked_by_me ? t('unlike') : t('like')}: ${post.likes}`}
          onClick={() => reaction.mutate(post.id, { onError: () => feedback(t('saveFailed'), 'error') })}
          className={`${postAction} hover:bg-accent-soft hover:text-accent disabled:opacity-50 ${post.liked_by_me ? 'bg-accent-soft text-accent' : 'bg-neutral-soft/70 text-ink-2'}`}>
          <Icon name="favorite" size={18} filled={post.liked_by_me} />{post.likes}
        </button>
        <Link to={`${detail ? '' : `/posts/${post.id}`}#comments-${post.id}`} aria-label={`${t('commentsTitle')}: ${post.comments}`}
          className={`${postAction} bg-neutral-soft/70 text-ink-2 hover:bg-accent-soft hover:text-accent`}>
          <Icon name="chat_bubble" size={18} />{post.comments}
        </Link>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 px-1 text-caption tabular-nums text-ink-2" aria-label={`${t('postViews')}: ${post.views}`} title={t('postViews')}>
          <Icon name="visibility" size={16} />{post.views}
        </span>
      </footer>
    </Card>
    </article>
  );
}
