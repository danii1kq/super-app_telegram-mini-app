import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { SupportMethods } from '@/apps/SupportPage';
import { ApiError } from '@/shared/api/client';
import { useI18n, type DictKey } from '@/shared/i18n';
import { BackButton } from '@/shared/telegram/hooks';
import { deviceStorage } from '@/shared/telegram/sdk';
import { AppHeader, Icon } from '@/shared/ui';
import { ToastProvider } from '@/shared/ui/toast';
import { sendStoryTurn, STORY_ROOT, STORY_SIMULATION, storyQuery, type Story, type StoryMessage, type StoryTurn } from './stories';

function StorySupport() {
  const { t } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const close = () => dialog.current?.close();

  useLayoutEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);

  return (
    <div className="story-support-bar">
      <button type="button" className="story-support-banner" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="handshake" size={22} />
        <span><strong>{t('storySupportTitle')}</strong><small>{t('storySupportHint')}</small></span>
        <Icon name="chevron_right" size={19} />
      </button>
      {open && (
        <dialog ref={dialog} className="story-support-dialog" aria-labelledby="story-support-title" onClose={() => setOpen(false)}>
          <BackButton onClick={close} />
          <header>
            <h2 id="story-support-title">{t('supportTitle')}</h2>
            <button type="button" onClick={close} aria-label={t('close')}><Icon name="close" size={21} /></button>
          </header>
          <ToastProvider><SupportMethods /></ToastProvider>
        </dialog>
      )}
    </div>
  );
}

function StoryLine({ message, fresh = false }: { message: StoryMessage; fresh?: boolean }) {
  const { t } = useI18n();
  const narrator = message.role === 'story';
  const label = message.effect === 'radio' ? 'storyRadio' : message.effect === 'system' ? 'storySystem' : 'storyNarrator';

  return (
    <li className="story-line" data-role={message.role} data-effect={message.effect} data-fresh={fresh || undefined}>
      <div className="story-line-label">
        {narrator ? <span className="story-line-mark" aria-hidden="true" /> : null}
        {t(narrator ? label : 'storyYou')}
      </div>
      <p>{message.text}</p>
    </li>
  );
}

function turnError(error: unknown): DictKey {
  if (!(error instanceof ApiError)) return 'storyTurnFailed';
  if (error.code === 'story_changed') return 'storyChanged';
  if (error.code === 'story_mode_changed') return 'storyModeChanged';
  if (error.code === 'story_busy') return 'storyBusy';
  if (error.code === 'story_unavailable') return 'storyOffline';
  if (error.status === 429) return 'storyRateLimit';
  return 'storyTurnFailed';
}

export function StoryChat({ story }: { story: Story }) {
  const { t, lang } = useI18n();
  const { me } = useSession();
  const navigate = useNavigate();
  const client = useQueryClient();
  const settings = storyQuery(story, lang, me?.id ?? '');
  const query = useQuery(settings);
  const save = query.data;
  const localModel = !STORY_SIMULATION && save?.ai_enabled === true && save.ai_local === true;
  const modeLabel = STORY_SIMULATION ? 'storySimulationBadge' : localModel ? 'storyLocalModel' : undefined;
  const consentKey = `srunal.story.deepseek.v1.${me?.id ?? ''}`;
  const [consent, setConsent] = useState(() => deviceStorage.get(consentKey) === 'yes');
  const [draft, setDraft] = useState('');
  const [notice, setNotice] = useState<DictKey>();
  const [freshVersion, setFreshVersion] = useState<number>();
  const frame = useRef<HTMLElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const sameTurn = useRef<StoryTurn | null>(null);
  const sending = useRef(false);
  const mutation = useMutation({
    mutationFn: (turn: StoryTurn) => sendStoryTurn(story, lang, turn),
    onSuccess: async (next) => {
      await client.cancelQueries({ queryKey: settings.queryKey });
      client.setQueryData(settings.queryKey, next);
      setFreshVersion(next.version);
      setDraft('');
      sameTurn.current = null;
    },
    onError: async (error) => {
      const key = turnError(error);
      setNotice(key);
      if (key === 'storyChanged' || key === 'storyModeChanged' || key === 'storyOffline') {
        if (key !== 'storyOffline') sameTurn.current = null;
        await query.refetch();
      }
    },
    onSettled: () => { sending.current = false; },
  });

  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const node = frame.current;
    if (!viewport || !node) return;
    const update = () => {
      const scroll = transcript.current;
      const atEnd = scroll && scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop < 32;
      node.style.setProperty('--story-viewport-height', `${viewport.height}px`);
      if (atEnd) scroll.scrollTop = scroll.scrollHeight;
    };
    update();
    viewport.addEventListener('resize', update);
    return () => viewport.removeEventListener('resize', update);
  }, []);

  useLayoutEffect(() => {
    const node = transcript.current;
    if (node && (save?.version || mutation.isPending)) node.scrollTop = node.scrollHeight;
  }, [save?.version, mutation.isPending]);

  const action = draft.trim();
  const canSend = Boolean(save?.ai_enabled && (STORY_SIMULATION || localModel || consent) && action && !mutation.isPending);
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!save || !canSend || sending.current) return;
    const previous = sameTurn.current;
    const localOnly = localModel ? true : undefined;
    const turn: StoryTurn = previous?.action === action && previous.localOnly === localOnly
      ? previous : { action, version: save.version, clientId: crypto.randomUUID(), localOnly };
    sameTurn.current = turn;
    sending.current = true;
    setNotice(undefined);
    mutation.mutate(turn);
  };

  const submitOnEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  const outgoing = mutation.isPending && mutation.variables?.version === save?.version ? mutation.variables : undefined;

  return (
    <>
      <AppHeader title={t(story.title)} leadingIcon={story.icon} onBack={() => navigate(STORY_ROOT)}
        trailing={modeLabel ? <span className="story-mode-badge">{t(modeLabel)}</span> : null} />
      <main ref={frame} className="story-chat" data-world={story.id} data-no-pull-refresh>
        <StorySupport />
        <div className="story-scroll" ref={transcript}>
          {save ? (
            <div className="story-thread">
              {!save.version ? <div className="story-opening-art" aria-hidden="true" /> : null}
              <ol className="story-lines" aria-label={t('storyLog')} aria-live="polite" aria-relevant="additions text">
                {save.messages.map((message, index) => (
                  <StoryLine key={save.version * 2 + index - save.messages.length} message={message}
                    fresh={index + 1 === save.messages.length && (save.version === 0 || save.version === freshVersion)} />
                ))}
                {outgoing ? <StoryLine key="outgoing" message={{ role: 'player', text: outgoing.action }} fresh /> : null}
              </ol>
              {mutation.isPending ? (
                <p role="status" className="story-pending"><span aria-hidden="true"><i /><i /><i /></span>{t('storyThinking')}</p>
              ) : null}
            </div>
          ) : query.isError ? (
            <div className="story-load-state">
              <p>{t('storyLoadFailed')}</p>
              <button type="button" onClick={() => void query.refetch()} disabled={query.isFetching}>{t('retry')}</button>
            </div>
          ) : <p className="story-load-state" role="status">{t('loading')}</p>}
        </div>
        {save ? (
          <form className="story-composer" onSubmit={submit}>
            <div className="story-composer-inner">
              {notice ? <p className="story-notice" role="alert">{t(notice)}</p> : null}
              {!save.ai_enabled ? <p className="story-notice">{t('storyOffline')}</p> : null}
              {save.ai_enabled && !STORY_SIMULATION && !localModel && !consent ? (
                <label className="story-consent">
                  <input type="checkbox" checked={consent} onChange={event => {
                    const granted = event.currentTarget.checked;
                    setConsent(granted);
                    if (granted) deviceStorage.set(consentKey, 'yes');
                  }} />
                  <span>{t('storyConsent')} <small>{t('storyPrivacyHint')}</small></span>
                </label>
              ) : null}
              <div className="story-input-row">
                <textarea value={draft} onChange={event => setDraft(event.target.value)} onKeyDown={submitOnEnter}
                  aria-label={t('storyAction')} placeholder={t(story.example)} rows={2} maxLength={800} enterKeyHint="send"
                  disabled={!save.ai_enabled} readOnly={mutation.isPending} />
                <button type="submit" aria-label={t('storySend')} disabled={!canSend}><Icon name="send" size={22} /></button>
              </div>
            </div>
          </form>
        ) : null}
      </main>
    </>
  );
}
