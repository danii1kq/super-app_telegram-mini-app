import { useState } from 'react';
import { ApiError } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { PrimaryButton, SecondaryButton } from '@/shared/ui';
import type { Post } from './api';
import { useEditPost } from './mutations';

export function PostEditForm({ post, close }: { post: Post; close: () => void }) {
  const t = useT();
  const edit = useEditPost(post.id);
  const [original] = useState(() => ({ body: post.body, editedAt: post.edited_at ?? '' }));
  const [draft, setDraft] = useState(original.body);
  const body = draft.trim();
  const tooLong = [...body].length > 4000;
  const conflict = edit.error instanceof ApiError && edit.error.status === 409;
  const canSave = !edit.isPending && !conflict && body !== original.body && !tooLong && (!!body || !!post.attachment);

  return <form className="flex flex-col gap-2 pt-3" onSubmit={(event) => {
    event.preventDefault();
    if (canSave) edit.mutate({ body, edited_at: original.editedAt }, { onSuccess: close });
  }}>
    <textarea autoFocus rows={4} aria-label={t('editPost')} value={draft} disabled={edit.isPending}
      onChange={(event) => setDraft(event.target.value)}
      className="w-full resize-y rounded-xl bg-neutral-soft/60 p-3 text-body-lg text-ink outline-none focus:ring-2 focus:ring-accent" />
    {tooLong || edit.isError ? <p role="alert" className="text-body-secondary text-danger">
      {t(tooLong ? 'postEditTooLong' : conflict ? 'postEditConflict' : 'saveFailed')}
    </p> : null}
    <div className="flex flex-wrap justify-end gap-2">
      <SecondaryButton disabled={edit.isPending} onClick={close}>{t('cancel')}</SecondaryButton>
      <PrimaryButton type="submit" disabled={!canSave} progress={edit.isPending}>{t('save')}</PrimaryButton>
    </div>
  </form>;
}
