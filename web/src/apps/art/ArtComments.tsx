import { useRef, useState, type FormEvent } from 'react';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { useArtAction, useArtPages } from './api';
import { ArtistLink, Dialog, ErrorMessage, More } from './components';
import type { Comment, Post } from './model';
import './comments-sheet.css';

export function ArtComments({ post, open, onClose }: { post: Post; open: boolean; onClose: () => void }) {
  const t = useT();
  const { me } = useSession();
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [highlighted, setHighlighted] = useState<string>();
  const input = useRef<HTMLTextAreaElement>(null);
  const path = `/posts/${post.id}/comments`;
  const data = useArtPages<Comment>(path, open);
  const action = useArtAction(post.id);
  const items = data.data?.pages.flatMap(page => page.items) ?? [];
  const visibleIDs = new Set(items.map(comment => comment.id));

  function selectReply(comment: Comment | null) {
    setReplyTo(comment);
    input.current?.focus();
  }

  function jumpToComment(id: string) {
    const comment = document.getElementById(`art-comment-${id}`);
    if (!comment) return;
    setHighlighted(id);
    comment.focus({ preventScroll: true });
    comment.scrollIntoView({ block: 'nearest' });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!body.trim() || action.isPending) return;
    action.mutate({ path, method: 'POST', body: { body, reply_to: replyTo?.id } }, {
      onSuccess: () => { setBody(''); setReplyTo(null); },
    });
  }

  return <Dialog title={t('artComments')} sheet open={open} onClose={onClose}>
    <div id="art-comments" className="art-comments-panel">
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
      {items.map(comment => {
        const quote = comment.reply_to;
        const quoteContent = quote && <><strong>{quote.author.name}</strong><span>{quote.body}</span></>;
        return <article id={`art-comment-${comment.id}`} className="art-comment" key={comment.id} tabIndex={-1}
          data-highlighted={highlighted === comment.id || undefined}>
          <ArtistLink person={comment.author} />
          {quote && (visibleIDs.has(quote.id)
            ? <button type="button" className="art-comment-quote art-comment-quote-jump" onClick={() => jumpToComment(quote.id)}>{quoteContent}</button>
            : <blockquote className="art-comment-quote">{quoteContent}</blockquote>)}
          <p className="art-comment-body">{comment.body}</p>
          <div className="art-comment-actions">
            <button type="button" className="art-link" aria-pressed={replyTo?.id === comment.id} disabled={action.isPending} onClick={() => selectReply(replyTo?.id === comment.id ? null : comment)}>{t('commentReply')}</button>
            {(comment.author.id === me?.id || post.author.id === me?.id) && <button type="button" className="art-link art-comment-delete" disabled={action.isPending} onClick={() =>
              action.mutate({ path: `/comments/${comment.id}`, method: 'DELETE' }, {
                onSuccess: () => setReplyTo(current => current?.id === comment.id ? null : current),
              })}>{t('artDelete')}</button>}
          </div>
        </article>;
      })}
      <More hasMore={data.hasNextPage} busy={data.isFetchingNextPage} load={() => void data.fetchNextPage()} />
    </div>
  </Dialog>;
}
