import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useComments } from './api';
import { useCreateComment } from './mutations';
import { apiUpload } from '@/shared/api/client';
import { useAvatar } from './useAvatar';
import { Avatar, Banner, Icon, PrimaryButton, SecondaryButton, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useI18n, useT } from '@/shared/i18n';
import { formatDateTime } from '@/shared/i18n/date';

/**
 * Comments under a post.
 *
 * The form starts as one compact button: a permanently open textarea takes half
 * the screen and looks like a chat, which this is not. The form opens on demand,
 * keeps the draft and the picked file on a failed send, and closes first on the
 * back button.
 */
export function CommentThread({ postId, enabled }: { postId: string; enabled: boolean }) {
  const t = useT();
  const { lang } = useI18n();
  const feedback = useFeedback();
  const comments = useComments(postId, enabled);
  const create = useCreateComment(postId);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const pick = (picked: File | null) => {
    setFile(picked);
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old);
      return picked ? URL.createObjectURL(picked) : '';
    });
  };

  const close = () => {
    setOpen(false);
    pick(null);
    setDraft('');
  };

  const submit = async () => {
    const body = draft.trim();
    if ((!body && !file) || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      const comment = await create.mutateAsync(body);
      if (file) {
        // The attachment goes to the comment that now exists, so a failed send
        // never leaves an orphan file.
        await apiUpload(
          `/comments/${comment.id}/attachment`,
          file,
          file.type || 'application/octet-stream',
        );
      }
      close();
      feedback(t('commentSent'));
    } catch {
      // The draft and the file stay, so a retry is one tap.
      feedback(t('commentFailed'), 'error');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <section id={`comments-${postId}`} aria-label={t('commentsTitle')} className="mt-3 scroll-mt-20 border-t border-line pt-3">
      <h2 className="pb-3 text-body-strong text-ink">{t('commentsTitle')}</h2>

      {open ? (
        <div className="flex flex-col gap-2">
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={busy}
            autoFocus
            placeholder={t('commentPlaceholder')}
            aria-label={t('commentPlaceholder')}
            rows={3}
            maxLength={2000}
            className="w-full resize-y rounded-xl bg-neutral-soft/60 p-3 text-body-lg text-ink outline-none placeholder:text-hint focus:ring-2 focus:ring-accent disabled:opacity-60"
          />
          {preview ? (
            <div className="relative overflow-hidden rounded-xl">
              <img src={preview} alt="" className="max-h-48 w-full object-cover" />
              <button
                type="button"
                onClick={() => pick(null)}
                aria-label={t('delete')}
                className="absolute right-2 top-2 flex size-9 items-center justify-center rounded-full bg-black/60 text-white"
              >
                <Icon name="close" size={18} />
              </button>
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <label className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-2 text-body-secondary text-ink-2">
              <Icon name="add_photo_alternate" size={20} />
              {t('commentAttach')}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                onChange={(event) => pick(event.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>
            <div className="ml-auto flex gap-2">
              <SecondaryButton onClick={close} disabled={busy}>{t('cancel')}</SecondaryButton>
              <PrimaryButton onClick={() => void submit()} disabled={(!draft.trim() && !file) || busy} progress={busy}>
                {t('send')}
              </PrimaryButton>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-neutral-soft/60 px-3 text-left text-body text-hint"
        >
          <Icon name="edit" size={18} className="text-accent" />
          {t('commentWrite')}
        </button>
      )}

      {comments.isLoading ? <Skeleton className="mt-3 h-16 w-full" /> : null}
      {comments.isError && !comments.isFetchNextPageError ? <div className="pt-3"><Banner tone="danger" icon="error" title={t('commentLoadFailed')}
        action={<button type="button" onClick={() => void comments.refetch()} className="min-h-11 font-semibold">{t('retry')}</button>} /></div> : null}
      {comments.data?.length === 0 ? <p className="py-3 text-caption text-ink-2">{t('commentEmpty')}</p> : null}
      <div className="flex flex-col gap-3 pt-3">
        {comments.data?.map((comment) => <CommentRow key={comment.id} comment={comment} lang={lang} />)}
      </div>
      {comments.isFetchNextPageError ? <p role="alert" className="pt-2 text-caption text-danger">{t('commentLoadFailed')}</p> : null}
      {comments.hasNextPage ? <div className="pt-3"><PrimaryButton full onClick={() => void comments.fetchNextPage()}
        disabled={comments.isFetching} progress={comments.isFetchingNextPage}>{comments.isFetchNextPageError ? t('retry') : t('loadMore')}</PrimaryButton></div> : null}
    </section>
  );
}

function CommentRow({ comment, lang }: { comment: { id: string; author_id: string; author_name: string; body: string; created_at: string }; lang: 'ru' | 'kk' | 'en' }) {
  const avatar = useAvatar(comment.author_id);
  return (
    <div className="rounded-xl bg-neutral-soft/40 p-3">
      <div className="flex items-center gap-2">
        <Avatar photoUrl={avatar} name={comment.author_name} size={28} />
        <Link to={`/people/${comment.author_id}`} className="min-h-11 min-w-0 flex-1 break-words py-2 text-body-secondary-strong text-ink">{comment.author_name}</Link>
        <time dateTime={comment.created_at} className="shrink-0 text-caption text-ink-2">{formatDateTime(comment.created_at, lang)}</time>
      </div>
      <p className="whitespace-pre-wrap break-words pt-1 text-body-lg text-ink [overflow-wrap:anywhere]">{comment.body}</p>
    </div>
  );
}
