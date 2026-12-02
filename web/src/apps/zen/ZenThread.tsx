import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { Banner, Icon, SecondaryButton, Skeleton } from '@/shared/ui';
import { sendZenMessage, useZenHistory, zenKeys, type ZenConsent, type ZenMessage } from './api';
import type { ZenCopy } from './copy';
import { ReportDialog } from './ReportDialog';

export interface ChatDraft {
  text: string;
  clientId: string;
}

export function ZenThread({ account, sessionId, draft, setDraft, consent, copy, onConsentRequired, onHelp }: {
  account: string;
  sessionId: string;
  draft: ChatDraft | undefined;
  setDraft: (value: ChatDraft | undefined) => void;
  consent: ZenConsent;
  copy: ZenCopy;
  onConsentRequired: () => void;
  onHelp: () => void;
}) {
  const { lang } = useI18n();
  const cache = useQueryClient();
  const history = useZenHistory(account, sessionId);
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState('');
  const [report, setReport] = useState<{ user?: ZenMessage; assistant: ZenMessage } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const followLatest = useRef(true);
  const olderHeight = useRef<number | null>(null);
  const messages = useMemo(() => {
    const entries = history.data?.pages.slice().reverse().flatMap(page => page.messages) ?? [];
    return [...new Map(entries.map(message => [message.id, message])).values()];
  }, [history.data]);

  useEffect(() => () => pending.current?.abort(), []);

  useLayoutEffect(() => {
    const list = scroller.current;
    if (!list) return;
    if (olderHeight.current !== null && !history.isFetchingNextPage) {
      list.scrollTop += list.scrollHeight - olderHeight.current;
      olderHeight.current = null;
    } else if (followLatest.current) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages, history.isFetchingNextPage, sending, failed]);

  const edit = (value: string) => {
    setFailed('');
    const text = Array.from(value).slice(0, 2000).join('');
    setDraft(text ? { text, clientId: crypto.randomUUID() } : undefined);
  };

  const submit = async () => {
    const text = draft?.text.trim();
    if (!text || !draft || pending.current || !history.data || !consent.generation_enabled) return;
    const controller = new AbortController();
    pending.current = controller;
    setFailed('');
    setSending(true);
    followLatest.current = true;
    try {
      const result = await sendZenMessage(sessionId, text, lang, draft.clientId, controller.signal);
      const key = zenKeys.history(account, sessionId);
      await cache.cancelQueries({ queryKey: key });
      if (controller.signal.aborted) return;
      cache.setQueryData<typeof history.data>(key, current => {
        const latest = current?.pages[0];
        if (!current || !latest) return current;
        const known = new Set(current.pages.flatMap(page => page.messages.map(message => message.id)));
        const added = [result.user_message, result.message].filter(message => message && !known.has(message.id));
        return {
          ...current,
          pages: [
            { ...latest, messages: [...latest.messages, ...added] },
            ...current.pages.slice(1),
          ],
        };
      });
      setDraft(undefined);
      void cache.invalidateQueries({ queryKey: zenKeys.sessions(account) });
      if (result.isCrisis || result.crisis || result.help) onHelp();
    } catch (error) {
      if (controller.signal.aborted) return;
      setFailed(error instanceof ApiError && error.retryAt !== undefined ? error.message : copy.failed);
      if (error instanceof ApiError && error.code === 'zen_consent_required') onConsentRequired();
    } finally {
      pending.current = null;
      setSending(false);
    }
  };

  return <>
    <div ref={scroller} className="zen-transcript min-h-0 flex-1 overflow-y-auto overscroll-contain px-1"
      role="region" aria-label={copy.transcript} onScroll={() => {
        const list = scroller.current;
        if (list) followLatest.current = list.scrollHeight - list.scrollTop - list.clientHeight < 80;
      }}>
      <div className="mx-auto flex min-h-full max-w-[44rem] flex-col gap-3 pb-3 pt-4">
        {history.isLoading ? <><Skeleton className="h-14 w-2/3 rounded-2xl" /><Skeleton className="h-14 w-3/5 self-end rounded-2xl" /></> : null}
        {history.isError && !history.data ? <Banner tone="warning" icon="history" title={copy.loadFailed}
          action={<SecondaryButton onClick={() => void history.refetch()}>{copy.retry}</SecondaryButton>} /> : null}
        {history.hasNextPage ? <div className="self-center">
          <SecondaryButton disabled={history.isFetchingNextPage} onClick={() => {
            olderHeight.current = scroller.current?.scrollHeight ?? null;
            followLatest.current = false;
            void history.fetchNextPage();
          }}>{copy.loadOlder}</SecondaryButton>
        </div> : null}
        {!history.isLoading && history.data && messages.length === 0 ? <div className="m-auto w-full max-w-md px-3 py-5">
          <p className="mb-1 text-headline-md text-ink">{copy.startTitle}</p>
          <p className="text-body-secondary text-ink-2">{copy.empty}</p>
          {consent.generation_enabled ? <div className="mt-4 flex flex-wrap gap-2">
            {copy.starters.map(text => <button key={text} type="button" disabled={sending}
              className="min-h-11 rounded-xl border border-line bg-surface px-3 text-left text-caption text-accent hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-accent"
              onClick={() => { edit(text); input.current?.focus(); }}>{text}</button>)}
          </div> : null}
        </div> : null}
        {messages.map((message, index) => {
          const user = message.role === 'user';
          const reportedUser = message.role === 'assistant' ? messages[index - 1] : undefined;
          return <div key={message.id} className={'flex max-w-[93%] flex-col sm:max-w-[86%] '
            + (user ? 'self-end items-end' : 'self-start items-start')}>
            <article className={'min-w-0 w-full rounded-2xl px-4 py-3 ' + (user ? 'rounded-br-sm bg-accent-soft' : 'rounded-bl-sm border border-line bg-surface')}>
              <span className="mb-1 block text-caption font-semibold text-ink-2">{user ? copy.you : copy.assistant}</span>
              <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-body-lg text-ink">{message.text}</p>
              <time dateTime={message.created_at} className="mt-1 block text-[11px] text-ink-2">{new Date(message.created_at).toLocaleString(lang, { dateStyle: 'short', timeStyle: 'short' })}</time>
            </article>
            {!user && message.is_crisis ? <button type="button" className="zen-text-button" onClick={onHelp}>{copy.helpContacts}</button> : null}
            {!user && !message.is_crisis ? <button type="button" className="zen-text-button" onClick={() => setReport({
              user: reportedUser?.role === 'user' ? reportedUser : undefined, assistant: message,
            })}>
              <Icon name="report" size={16} />{copy.report}
            </button> : null}
          </div>;
        })}
        {sending && draft ? <div className="max-w-[93%] self-end rounded-2xl rounded-br-sm bg-accent-soft px-4 py-3 sm:max-w-[86%]">
          <span className="mb-1 block text-caption font-semibold text-ink-2">{copy.you}</span>
          <p className="whitespace-pre-wrap [overflow-wrap:anywhere] text-body-lg text-ink">{draft.text.trim()}</p>
        </div> : null}
        {sending ? <div role="status" className="inline-flex items-center gap-2 self-start rounded-xl bg-surface px-3 py-2 text-caption text-ink-2">
          <span className="size-2 rounded-full bg-accent motion-safe:animate-pulse" aria-hidden="true" />{copy.thinking}
        </div> : null}
      </div>
    </div>
    <form className="mx-auto w-full max-w-[44rem] shrink-0 border-t border-line bg-page pt-2" onSubmit={event => {
      event.preventDefault();
      void submit();
    }}>
      {!consent.generation_enabled ? <p className="mb-2 px-1 text-caption text-ink-2" role="status">{copy.composerUnavailable}</p> : null}
      {failed ? <div role="alert" className="mb-2 flex flex-wrap items-center justify-between gap-2 px-1 text-caption text-danger">
        <p>{failed}</p>
        <SecondaryButton onClick={() => void submit()} disabled={sending}>{copy.retry}</SecondaryButton>
      </div> : null}
      <div className="flex items-end gap-2 rounded-2xl border border-line bg-surface p-2">
        <label htmlFor="zen-message" className="sr-only">{copy.placeholder}</label>
        <textarea ref={input} id="zen-message" rows={2} value={draft?.text ?? ''} placeholder={copy.placeholder}
          onChange={event => edit(event.target.value)} readOnly={sending} disabled={!consent.generation_enabled}
          className="min-h-11 max-h-28 w-full resize-none bg-transparent px-2 py-1 text-base text-ink outline-none placeholder:text-hint"
          onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              void submit();
            }
          }} />
        <button type="submit" disabled={!draft?.text.trim() || !history.data || !consent.generation_enabled || sending}
          aria-label={copy.send} className="motion-tap inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-accent px-3 text-button text-btn-text focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50">
          <Icon name="send" size={18} /><span className="hidden sm:inline">{copy.send}</span>
        </button>
      </div>
    </form>
    {report ? <ReportDialog pair={report} copy={copy} onClose={() => setReport(null)} /> : null}
  </>;
}
