import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCreatePost } from './mutations';
import { apiUpload } from '@/shared/api/client';
import { setClosingConfirmation } from '@/shared/telegram/sdk';
import { AppHeader, Banner, FieldError, Icon, PrimaryButton, Screen, SecondaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';
import { useSession } from '@/app/session';

/**
 * Compose a post.
 *
 * A full screen with its own back button, not a card above the feed: the feed
 * keeps its scroll position and the composer gets the room a photo preview
 * needs. The draft is guarded while it is non-empty, and a failed publish keeps
 * both the text and the picked file.
 */
export function PostComposerPage() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const { status } = useSession();
  const create = useCreatePost();

  const [draft, setDraft] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const dirty = draft.trim().length > 0 || file !== null;

  // Telegram asks before closing the app while the draft is unsaved.
  useEffect(() => {
    setClosingConfirmation(dirty);
    return () => setClosingConfirmation(false);
  }, [dirty]);

  // The object URL is released when the file changes or the screen unmounts.
  useEffect(() => {
    if (!file) {
      setPreview('');
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const pick = (picked: File | null) => {
    setError('');
    setFile(picked);
  };

  const publish = async () => {
    const body = draft.trim();
    if ((!body && !file) || submitting.current || status !== 'ready') return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const post = await create.mutateAsync({ body, audience: 'public' });
      if (file) {
        // The attachment goes to the post that now exists, so a failed upload
        // never leaves an orphan file behind.
        await apiUpload(
          `/posts/${post.id}/attachment`,
          file,
          file.type || 'application/octet-stream',
        );
      }
      setClosingConfirmation(false);
      feedback(t('published'));
      navigate('/feed', { replace: true });
    } catch (failure) {
      // The draft and the file stay, so a retry is one tap.
      setError(failure instanceof Error ? failure.message : t('publishFailed'));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen header={<AppHeader title={t('writePost')} onBack={() => navigate('/feed')} leadingIcon="edit" />} bottomSpace>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')} /></div> : null}

      <div className="flex flex-col gap-3 pt-2">
        <textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          autoFocus
          placeholder={t('postPlaceholder')}
          aria-label={t('postPlaceholder')}
          rows={6}
          maxLength={4000}
          disabled={busy}
          className="w-full resize-y rounded-xl border border-control-line bg-surface p-3 text-body-lg text-ink outline-none placeholder:text-hint focus:ring-2 focus:ring-accent disabled:opacity-60"
        />

        {preview ? (
          <div className="relative overflow-hidden rounded-xl bg-neutral-soft/60">
            <img src={preview} alt="" className="max-h-72 w-full object-contain" />
            <button
              type="button"
              onClick={() => pick(null)}
              disabled={busy}
              aria-label={t('delete')}
              className="absolute right-2 top-2 flex size-9 items-center justify-center rounded-full bg-black/60 text-white disabled:opacity-50"
            >
              <Icon name="close" size={18} />
            </button>
          </div>
        ) : null}

        <div className="flex items-center justify-between">
          <label className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl px-2 text-body-secondary text-ink-2">
            <Icon name="add_photo_alternate" size={20} />
            {t('commentAttach')}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={(event) => pick(event.target.files?.[0] ?? null)}
              disabled={busy}
              className="hidden"
            />
          </label>
          <span className="text-caption tabular-nums text-ink-2">{draft.length}/4000</span>
        </div>

        <p className="px-1 text-caption text-ink-2">{t('publicPostHint')}</p>
        {error ? <FieldError>{error}</FieldError> : null}

        <PrimaryButton
          full
          onClick={() => void publish()}
          disabled={(!draft.trim() && !file) || busy || status !== 'ready'}
          progress={busy}
        >
          {t('publish')}
        </PrimaryButton>
        <SecondaryButton full disabled={busy} onClick={() => navigate('/feed')}>{t('cancel')}</SecondaryButton>
      </div>
    </Screen>
  );
}
