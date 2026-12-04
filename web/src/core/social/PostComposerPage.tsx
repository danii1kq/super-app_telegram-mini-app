import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCreatePost } from './mutations';
import { deviceStorage, setClosingConfirmation } from '@/shared/telegram/sdk';
import { AppHeader, Banner, FieldError, Icon, PrimaryButton, Screen, SecondaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';
import { useSession } from '@/app/session';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';
import { emptyPoll, PollFields, pollPayload, type PollDraft } from './PollFields';

function readDraft(key: string): { text: string; requestKey?: string } {
  try {
    const value = JSON.parse(deviceStorage.get(key) ?? 'null');
    if (typeof value?.text === 'string') {
      const requestKey = typeof value.requestKey === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.requestKey)
        ? value.requestKey : undefined;
      return { text: value.text.slice(0, 4000), requestKey };
    }
  } catch { /* Ignore an invalid local draft. */ }
  return { text: '' };
}

/**
 * Compose a post.
 *
 * A full screen with its own back button, not a card above the feed: the feed
 * keeps its scroll position and the composer gets the room a photo preview
 * needs. The draft is guarded while it is non-empty, and a failed publish keeps
 * both the text and the picked file.
 */
export function PostComposerPage() {
  const { me } = useSession();
  return <Composer key={me?.id} />;
}

function Composer() {
  const t = useT();
  const navigate = useNavigate();
  const feedback = useFeedback();
  const { me, status } = useSession();
  const storageKey = me ? 'srunal.feed.draft.' + me.id : '';
  useDeviceKeys(storageKey);
  const create = useCreatePost();

  const [restored] = useState(() => storageKey ? readDraft(storageKey) : { text: '' });
  const [draft, setDraft] = useState(restored.text);
  const [file, setFile] = useState<File | null>(null);
  const [poll, setPoll] = useState<PollDraft>();
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const requestKey = useRef<string | undefined>(restored.requestKey);

  const dirty = draft.trim().length > 0 || file !== null || Boolean(poll);
  const pollInput = poll && pollPayload(poll);
  const publishable = poll ? Boolean(pollInput) : Boolean(draft.trim() || file);
  function changePoll(value?: PollDraft) {
    requestKey.current = undefined;
    storeDraft(draft);
    setPoll(value);
  }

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

  const storeDraft = (text: string, key?: string) => {
    if (!storageKey) return;
    if (text.trim()) deviceStorage.set(storageKey, JSON.stringify({ text, requestKey: key }));
    else deviceStorage.remove(storageKey);
  };

  const changeDraft = (text: string) => {
    requestKey.current = undefined;
    setDraft(text);
    storeDraft(text);
  };

  const pick = (picked: File | null) => {
    setError('');
    requestKey.current = undefined;
    setFile(picked);
    storeDraft(draft);
  };

  const publish = async () => {
    const body = draft.trim();
    if (!publishable || submitting.current || status !== 'ready') return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      requestKey.current ??= crypto.randomUUID();
      if (!file && !poll) storeDraft(draft, requestKey.current);
      const snapshot = storageKey ? deviceStorage.get(storageKey) : null;
      const created = await create.mutateAsync({ body, audience: 'public', image: file, clientId: requestKey.current, poll: pollInput });
      if (storageKey && deviceStorage.get(storageKey) === snapshot) deviceStorage.remove(storageKey);
      setClosingConfirmation(false);
      feedback(t('published'));
      navigate(created.id ? `/posts/${created.id}` : '/feed', { replace: true });
    } catch (failure) {
      // The draft and the file stay, so a retry is one tap.
      setError(failure instanceof Error ? failure.message : t('publishFailed'));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen header={<AppHeader title={t('writePost')} onBack={() => navigate('/feed')} leadingIcon="edit" />} bottomSpace reading>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')} /></div> : null}

      <div className="flex flex-col gap-3 pt-2">
        <textarea
          value={draft}
          onChange={(event) => changeDraft(event.target.value)}
          autoFocus
          placeholder={t('postPlaceholder')}
          aria-label={t('postPlaceholder')}
          rows={6}
          maxLength={4000}
          disabled={busy}
          className="w-full resize-y rounded-xl bg-surface p-3 text-body-lg text-ink outline-none placeholder:text-hint focus:ring-2 focus:ring-accent disabled:opacity-60"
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

        <SecondaryButton disabled={busy} onClick={() => changePoll(poll ? undefined : emptyPoll())}>
          {t(poll ? 'pollRemove' : 'pollAdd')}
        </SecondaryButton>
        {poll && <PollFields draft={poll} change={changePoll} disabled={busy} />}
        <p className="px-1 text-caption text-ink-2">{t('publicPostHint')}</p>
        {draft.trim() && <div className="flex flex-wrap items-center justify-between gap-x-2 px-1">
          <span className="text-caption text-ink-2">{t('feedDraftDevice')}</span>
          <button type="button" disabled={busy} className="min-h-11 text-body-secondary text-accent"
            onClick={() => { setFile(null); setError(''); changeDraft(''); }}>{t('feedDraftClear')}</button>
        </div>}
        {error ? <FieldError>{error}</FieldError> : null}

        <PrimaryButton
          full
          onClick={() => void publish()}
          disabled={!publishable || busy || status !== 'ready'}
          progress={busy}
        >
          {t('publish')}
        </PrimaryButton>
        <SecondaryButton full disabled={busy} onClick={() => navigate('/feed')}>{t('cancel')}</SecondaryButton>
      </div>
    </Screen>
  );
}
