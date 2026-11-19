import { useRef, useState, type FormEvent } from 'react';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { useArtAction, useArtPages } from './api';
import { ArtistLink, ErrorMessage, More } from './components';
import type { Comment, Post } from './model';

export function ArtComments({ post }: { post: Post }) {
  const t = useT();
  const { me } = useSession();
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const path = `/posts/${post.id}/comments`;
  const data = useArtPages<Comment>(path);
  const action = useArtAction(post.id);
  const items = data.data?.pages.flatMap(page => page.items) ?? [];
  const visibleIDs = new Set(items.map(comment => comment.id));

  function selectReply(comment: Comment | null) {
    setReplyTo(comment);
    input.current?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim() || action.isPending) return;
    action.mutate({ path, method: 'POST', body: { body, reply_to: replyTo?.id } }, {
      onSuccess: () => { setBody(''); setReplyTo(null); },
    });
  }

  return <section id="art-comments" className="art-comments-panel" aria-labelledby="art-comments-title">
    <h2 id="art-comments-title"><span><Icon name="chat_bubble" size={19} /></span>{t('artComments')}</h2>
    {post.feedback_question && <section className="art-feedback-question">
      <h3>{t('artWantsFeedback')}</h3>
      <p>{post.feedback_question}</p>
    </section>}
    <form className="art-comment-form" onSubmit={submit}>
      {replyTo && <div className="art-comment-reply-target">
        <div className="art-comment-quote" role="status">
          <strong>{t('commentReplyingTo').replace('{name}', () => replyTo.author.name)}</strong>
          <span>{replyTo.body}</span>
        </div>
        <button type="button" className="art-icon" onClick={() => selectReply(null)} disabled={action.isPending} aria-label={t('commentCancelReply')}><Icon name="close" size={18} /></button>
      </div>}
      <div className="art-comment-input">
        <label className="sr-only" htmlFor="art-comment">{t('artCommentHint')}</label>
        <textarea ref={input} id="art-comment" value={body} onChange={event => setBody(event.target.value)} rows={2} maxLength={1000} required placeholder={t('artCommentHint')} disabled={action.isPending} />
        <button type="submit" className="art-button" disabled={action.isPending || !body.trim()} aria-label={t('artSend')} title={t('artSend')}><Icon name="send" size={20} /></button>
      </div>
    </form>
    <ErrorMessage error={data.error || action.error} />
    {data.isPending && <p role="status">{t('artLoading')}</p>}
    {!data.isPending && !data.error && !items.length && <p className="art-hint">{t('artEmptyComments')}</p>}
    {items.map(comment => <article id={`art-comment-${comment.id}`} className="art-comment" key={comment.id}>
      <ArtistLink person={comment.author} />
      {comment.reply_to && <blockquote className="art-comment-quote">
        <strong>{visibleIDs.has(comment.reply_to.id)
          ? <a href={`#art-comment-${comment.reply_to.id}`}>{comment.reply_to.author.name}</a>
          : comment.reply_to.author.name}</strong>
        <span>{comment.reply_to.body}</span>
      </blockquote>}
      <p className="art-comment-body">{comment.body}</p>
      <div className="art-comment-actions">
        <button type="button" className="art-link" aria-pressed={replyTo?.id === comment.id} disabled={action.isPending} onClick={() => selectReply(replyTo?.id === comment.id ? null : comment)}>{t('commentReply')}</button>
        {(comment.author.id === me?.id || post.author.id === me?.id) && <button type="button" className="art-link art-comment-delete" disabled={action.isPending} onClick={() =>
          action.mutate({ path: `/comments/${comment.id}`, method: 'DELETE' }, {
            onSuccess: () => setReplyTo(current => current?.id === comment.id ? null : current),
          })}>{t('artDelete')}</button>}
      </div>
    </article>)}
    <More hasMore={data.hasNextPage} busy={data.isFetchingNextPage} load={() => void data.fetchNextPage()} />
  </section>;
}
