import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCreatePost } from './mutations';
import { deviceStorage, setClosingConfirmation } from '@/shared/telegram/sdk';
import { AppHeader, Banner, FieldError, Icon, PrimaryButton, Screen, SecondaryButton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useT } from '@/shared/i18n';
import { useSession } from '@/app/session';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';
import { emptyPoll, PollFields, pollPayload, type PollDraft } from './PollFields';
import { createPostDraftStore, emptyPostDraft, type PostDraft } from './postDraft';
import { useTabMemory } from '@/app/tabMemory';
import { getSessionGeneration, isCurrentSession } from '@/shared/api/client';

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
  const memory = useTabMemory();
  const storageKey = me ? 'srunal.feed.draft.' + me.id : '';
  useDeviceKeys(storageKey);
  const create = useCreatePost();

  const [store] = useState(() => memory?.postDraft ?? createPostDraftStore({
    ...emptyPostDraft, ...(storageKey ? readDraft(storageKey) : undefined),
  }));
  const { text: draft, file, poll, pending: busy = false } = useSyncExternalStore(store.subscribe, store.get);
  const [preview, setPreview] = useState('');
  const [error, setError] = useState('');
  const mounted = useRef(false);

  useLayoutEffect(() => {
    if (memory) memory.postDraft = store;
    mounted.current = true;
    return () => { mounted.current = false; };
  }, [memory, store]);

  const dirty = draft.trim().length > 0 || file !== null || Boolean(poll);
  const pollInput = poll && pollPayload(poll);
  const publishable = poll ? Boolean(pollInput) : Boolean(draft.trim() || file);
  function changePoll(value?: PollDraft) {
    editDraft({ poll: value });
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

  const editDraft = (patch: Partial<PostDraft>) => {
    if (store.get().pending) return;
    const next = { ...store.get(), ...patch, requestKey: undefined };
    store.set(next);
    storeDraft(next.text);
    setError('');
  };

  const pick = (picked: File | null) => {
    if (picked && (!picked.size || picked.size > 20 * 1024 * 1024)) {
      setError(t('feedDraftFileLimit'));
      return;
    }
    editDraft({ file: picked });
  };

  const publish = async () => {
    const current = store.get();
    const poll = current.poll && pollPayload(current.poll);
    if (!publishable || current.pending || status !== 'ready') return;
    if (current.poll && !poll) {
      setError(t('feedDraftPollDeadline'));
      return;
    }
    const snapshot = { ...current, requestKey: current.requestKey ?? crypto.randomUUID(), pending: true };
    const generation = getSessionGeneration();
    store.set(snapshot);
    setError('');
    if (!snapshot.file && !snapshot.poll) storeDraft(snapshot.text, snapshot.requestKey);
    try {
      const created = await create.mutateAsync({ body: snapshot.text.trim(), audience: 'public', image: snapshot.file, clientId: snapshot.requestKey, poll });
      if (!isCurrentSession(generation) || store.get() !== snapshot) return;
      store.set(emptyPostDraft);
      if (storageKey) deviceStorage.remove(storageKey);
      if (mounted.current) {
        feedback(t('published'));
        navigate(created.id ? `/posts/${created.id}` : '/feed', { replace: true });
      }
    } catch (failure) {
      if (mounted.current && isCurrentSession(generation)) setError(failure instanceof Error ? failure.message : t('publishFailed'));
    } finally {
      if (store.get() === snapshot) store.set(isCurrentSession(generation) ? { ...snapshot, pending: false } : emptyPostDraft);
    }
  };

  return (
    <Screen header={<AppHeader title={t('writePost')} onBack={() => navigate('/feed')} leadingIcon="edit" />} bottomSpace reading>
      {status === 'outside' ? <div className="pt-2"><Banner tone="warning" icon="info" title={t('openInTelegram')} /></div> : null}

      <div className="flex flex-col gap-3 pt-2">
        <textarea
          value={draft}
          onChange={event => editDraft({ text: event.target.value })}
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
              onChange={event => {
                const next = event.target.files?.[0];
                event.target.value = '';
                if (next) pick(next);
              }}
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
        {dirty && <div className="flex flex-wrap items-center justify-between gap-x-2 px-1">
          <span className="text-caption text-ink-2">{t(file || poll ? 'feedDraftSession' : 'feedDraftDevice')}</span>
          <button type="button" disabled={busy} className="min-h-11 text-body-secondary text-accent"
            onClick={() => editDraft({ ...emptyPostDraft, poll: undefined })}>{t('feedDraftClear')}</button>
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
