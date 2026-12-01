import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useI18n } from '@/shared/i18n';
import { deviceStorage } from '@/shared/telegram/sdk';
import { useViewport } from '@/shared/useViewport';
import { AppHeader, Banner, Icon, PrimaryButton, SecondaryButton, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { createZenSession, deleteZenData, useZenSessions, zenKeys, type ZenConsent, type ZenSession } from '../api';
import { CrisisHelp } from '../CrisisHelp';
import { DeepSeekCheck } from '../DeepSeekCheck';
import { OfflinePractice } from '../OfflinePractice';
import { MemoryPanel } from '../MemoryPanel';
import { ZenDialog } from '../ZenDialog';
import { ZenThread, type ChatDraft } from '../ZenThread';
import { zenCopy } from '../copy';
import { parseZenDraft, zenDraftKey } from '../draft';
import '../zen.css';

type Panel = 'sessions' | 'new' | 'settings' | 'memory' | 'help' | 'practice' | 'deepseek';
type DeleteScope = 'chat' | 'all' | 'consent';

export default function ZenChatPage({ consent }: { consent: ZenConsent }) {
  const { me } = useSession();
  const { lang } = useI18n();
  const copy = zenCopy[lang];
  const navigate = useNavigate();
  const feedback = useFeedback();
  const cache = useQueryClient();
  const wide = useViewport() !== 'mobile';
  const account = me?.id ?? '';
  const list = useZenSessions(account);
  const [selected, setSelected] = useState('');
  const [panel, setPanel] = useState<Panel>();
  const [deleting, setDeleting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [drafts, setDrafts] = useState<Record<string, ChatDraft | undefined>>({});
  const oldKey = account ? zenDraftKey(account) : '';
  const [oldDraft, setOldDraft] = useState(() => oldKey ? parseZenDraft(deviceStorage.get(oldKey)) : null);
  const root = useRef<HTMLElement>(null);
  const operation = useRef<AbortController | null>(null);
  const sessions = list.data?.pages.flatMap(page => page.sessions) ?? [];
  const active = selected || sessions[0]?.id || '';
  const activeSession = sessions.find(session => session.id === active);
  const titleOf = (session: ZenSession) => session.legacy ? copy.previousChat : session.title;
  const forgetConsent = async () => {
    const key = ['zen', account, 'consent'];
    await cache.cancelQueries({ queryKey: key });
    cache.setQueryData<{ consent: ZenConsent }>(key, { consent: { ...consent, accepted: false, version: 0 } });
    void cache.invalidateQueries({ queryKey: key });
  };

  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => { if (oldKey) deviceStorage.remove(oldKey); }, [oldKey]);
  useEffect(() => {
    if (!active || !oldDraft) return;
    setDrafts(values => active in values ? values : { ...values, [active]: oldDraft });
    setOldDraft(null);
  }, [active, oldDraft]);
  useEffect(() => {
    if (!selected && active) setSelected(active);
  }, [active, selected]);

  useLayoutEffect(() => {
    const node = root.current;
    const viewport = window.visualViewport;
    if (!node || !viewport) return;
    const resize = () => node.style.setProperty('--zen-viewport-height', viewport.height + 'px');
    resize();
    viewport.addEventListener('resize', resize);
    return () => viewport.removeEventListener('resize', resize);
  }, []);

  const create = async () => {
    if (operation.current) return;
    const controller = new AbortController();
    operation.current = controller;
    setCreating(true);
    try {
      const { session } = await createZenSession(newTitle.trim() || copy.untitledChat, controller.signal);
      const key = zenKeys.sessions(account);
      await cache.cancelQueries({ queryKey: key });
      if (controller.signal.aborted) return;
      cache.setQueryData<typeof list.data>(key, value => {
        const latest = value?.pages[0];
        if (!value || !latest) return { pages: [{ sessions: [session] }], pageParams: [null] };
        return { ...value, pages: [{ ...latest, sessions: [session, ...latest.sessions.filter(item => item.id !== session.id)] }, ...value.pages.slice(1)] };
      });
      setSelected(session.id);
      setPanel(undefined);
    } catch {
      if (!controller.signal.aborted) {
        setPanel(undefined);
        feedback(copy.createFailed, 'error');
      }
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setCreating(false);
    }
  };

  const erase = async (scope: DeleteScope) => {
    const confirmation = scope === 'chat' ? copy.confirmDeleteChat : scope === 'all' ? copy.confirmClear : copy.confirmRevoke;
    if (operation.current || !window.confirm(confirmation)) return;
    const controller = new AbortController();
    operation.current = controller;
    setDeleting(true);
    setPanel(undefined);
    const historyKey = zenKeys.history(account, scope === 'chat' ? active : undefined);
    const sessionsKey = zenKeys.sessions(account);
    const memoryKey = zenKeys.memory(account);
    try {
      await deleteZenData(scope, active, controller.signal);
      await Promise.all([
        cache.cancelQueries({ queryKey: historyKey }),
        cache.cancelQueries({ queryKey: sessionsKey }),
        cache.cancelQueries({ queryKey: memoryKey }),
      ]);
      if (controller.signal.aborted) return;
      cache.removeQueries({ queryKey: historyKey });
      cache.removeQueries({ queryKey: memoryKey });
      if (scope === 'chat') {
        cache.setQueryData<typeof list.data>(sessionsKey, value => value && {
          ...value,
          pages: value.pages.map(page => ({ ...page, sessions: page.sessions.filter(session => session.id !== active) })),
        });
        setDrafts(values => {
          const next = { ...values };
          delete next[active];
          return next;
        });
        void cache.invalidateQueries({ queryKey: sessionsKey });
      } else {
        cache.setQueryData<typeof list.data>(sessionsKey, () => ({ pages: [{ sessions: [] }], pageParams: [null] }));
        setDrafts({});
        setOldDraft(null);
      }
      setSelected('');
      feedback(scope === 'chat' ? copy.chatDeleted : scope === 'consent' ? copy.revoked : copy.cleared);
      if (scope === 'consent') await forgetConsent();
    } catch {
      if (!controller.signal.aborted) {
        feedback(copy.deleteFailed, 'error');
        void cache.invalidateQueries({ queryKey: historyKey });
      }
    } finally {
      operation.current = null;
      if (!controller.signal.aborted) setDeleting(false);
    }
  };

  const openNew = () => {
    setNewTitle('');
    setPanel('new');
  };

  const sessionList = <div className="flex min-h-0 flex-col gap-2">
    <PrimaryButton full onClick={openNew} progress={creating} disabled={deleting}><Icon name="add" size={19} />{copy.newChat}</PrimaryButton>
    {list.isLoading ? <Skeleton className="h-20 rounded-xl" /> : null}
    {list.isError ? <div className="flex flex-col items-start gap-2">
      <p role="alert" className="text-caption text-danger">{copy.loadFailed}</p>
      <SecondaryButton onClick={() => void list.refetch()}>{copy.retry}</SecondaryButton>
    </div> : null}
    <ul className="flex flex-col gap-1">
      {sessions.map(session => <li key={session.id}>
        <button type="button" aria-current={session.id === active ? true : undefined} disabled={deleting}
          className="flex min-h-12 w-full items-center gap-2 rounded-xl px-3 py-1.5 text-left text-ink hover:bg-neutral-soft focus-visible:outline-2 focus-visible:outline-accent aria-[current=true]:bg-accent-soft aria-[current=true]:text-accent"
          onClick={() => { setSelected(session.id); setPanel(undefined); }}>
          <Icon name="chat_bubble" size={17} />
          <span className="min-w-0"><span className="block truncate text-body-secondary-strong">{titleOf(session)}</span>
            <time dateTime={session.updated_at} className="block text-caption text-ink-2">{new Date(session.updated_at).toLocaleDateString(lang)}</time>
          </span>
        </button>
      </li>)}
    </ul>
    {list.hasNextPage ? <SecondaryButton disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{copy.loadOlder}</SecondaryButton> : null}
  </div>;

  return <>
    <AppHeader title={<span className="inline-flex items-center gap-2">SruZen <small className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning">{copy.alpha}</small></span>}
      leadingIcon="chat_bubble" onBack={() => navigate('/apps')} trailing={<>
        {!wide ? <button type="button" className="zen-icon-button" aria-label={copy.chats} onClick={() => setPanel('sessions')}><Icon name="chat" size={21} /></button> : null}
        <button type="button" className="zen-icon-button" aria-label={copy.chatSettings} onClick={() => setPanel('settings')}><Icon name="settings" size={21} /></button>
      </>} />
    <main ref={root} className="zen-shell screen-content bg-page" data-no-pull-refresh>
      <div className="zen-layout">
        {wide ? <aside className="min-h-0 overflow-y-auto overscroll-contain border-e border-line pe-3" aria-label={copy.chats}>
          <h2 className="px-1 pb-2 text-headline-md text-ink">{copy.chats}</h2>
          {sessionList}
        </aside> : null}
        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="shrink-0 border-b border-line pb-2">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0">
              <div className="min-w-0 grow basis-32"><h2 className="truncate text-headline-md text-ink">{activeSession ? titleOf(activeSession) : copy.subtitle}</h2></div>
              <button type="button" className="zen-text-button" onClick={() => setPanel('help')}><Icon name="support_agent" size={17} />{copy.helpNow}</button>
            </div>
            <p className="text-caption text-ink-2">{copy.aiLimit}</p>
            {!consent.generation_enabled || consent.test_adapter ? <p className="mt-1 text-caption text-ink-2" role="status">
              {consent.test_adapter ? copy.testMode : copy.generationOff}
            </p> : null}
            <div className="flex flex-wrap gap-x-4">
              <button type="button" className="zen-text-button" onClick={() => setPanel('practice')}><Icon name="article" size={17} />{copy.practice}</button>
              {consent.deepseek_check ? <button type="button" className="zen-text-button" onClick={() => setPanel('deepseek')}>
                <Icon name="science" size={17} />{copy.deepSeekCheck.title}
              </button> : null}
            </div>
          </div>
          {active && !deleting ? <ZenThread key={active} account={account} sessionId={active} consent={consent} copy={copy}
            draft={drafts[active] ?? oldDraft ?? undefined}
            setDraft={value => setDrafts(values => ({ ...values, [active]: value }))}
            onHelp={() => setPanel('help')} onConsentRequired={() => void forgetConsent()} />
            : <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-4 text-center">
              {list.isLoading || deleting ? <Skeleton className="h-28 w-full max-w-sm rounded-2xl" /> :
                <div className="flex max-w-sm flex-col items-center gap-3">
                  {list.isError ? <Banner tone="warning" icon="history" title={copy.loadFailed}
                    action={<SecondaryButton onClick={() => void list.refetch()}>{copy.retry}</SecondaryButton>} /> : null}
                  <span className="grid size-12 place-items-center rounded-2xl bg-accent-soft text-accent"><Icon name="chat_bubble" size={25} /></span>
                  <p className="text-headline-md text-ink">{copy.startTitle}</p>
                  <p className="text-body-secondary text-ink-2">{copy.empty}</p>
                  <PrimaryButton onClick={openNew} progress={creating}><Icon name="add" size={19} />{copy.newChat}</PrimaryButton>
                </div>}
            </div>}
        </div>
      </div>
    </main>
    {panel === 'sessions' && !wide ? <ZenDialog title={copy.chats} closeLabel={copy.back} onClose={() => setPanel(undefined)}>{sessionList}</ZenDialog> : null}
    {panel === 'new' ? <ZenDialog key="new" title={copy.newChat} closeLabel={copy.back} onClose={() => { if (!creating) setPanel(undefined); }}>
      <form className="flex flex-col gap-3" onSubmit={event => { event.preventDefault(); void create(); }}>
        <label htmlFor="zen-new-title" className="text-body-secondary-strong text-ink">{copy.newTitle}</label>
        <input id="zen-new-title" type="text" value={newTitle} maxLength={60} disabled={creating} autoComplete="off"
          placeholder={copy.untitledChat} onChange={event => setNewTitle(event.target.value)}
          className="min-h-11 rounded-xl border border-line bg-page px-3 text-base text-ink" />
        <p className="text-caption text-ink-2">{copy.newTitleHint}</p>
        <PrimaryButton type="submit" full progress={creating}>{copy.createChat}</PrimaryButton>
      </form>
    </ZenDialog> : null}
    {panel === 'help' ? <ZenDialog title={copy.helpNow} closeLabel={copy.back} onClose={() => setPanel(undefined)}>
      <CrisisHelp copy={copy} onClose={() => setPanel(undefined)} />
    </ZenDialog> : null}
    {panel === 'practice' ? <ZenDialog title={copy.practice} closeLabel={copy.back} onClose={() => setPanel(undefined)}>
      <OfflinePractice copy={copy} onClose={() => setPanel(undefined)} />
    </ZenDialog> : null}
    {panel === 'deepseek' && consent.deepseek_check ? <ZenDialog title={copy.deepSeekCheck.title} closeLabel={copy.back} onClose={() => setPanel(undefined)}>
      <DeepSeekCheck language={lang} copy={copy} />
    </ZenDialog> : null}
    {panel === 'settings' ? <ZenDialog title={copy.chatSettings} closeLabel={copy.back} onClose={() => setPanel(undefined)}>
      <div className="flex flex-col gap-2">
        <SecondaryButton onClick={() => setPanel('memory')} full disabled={deleting}>{copy.memoryTitle}</SecondaryButton>
        {active ? <Action label={copy.deleteChat} onClick={() => void erase('chat')} disabled={creating || deleting} /> : null}
        <Action label={copy.clear} onClick={() => void erase('all')} disabled={creating || deleting} />
        <Action label={copy.revoke} onClick={() => void erase('consent')} disabled={creating || deleting} />
      </div>
    </ZenDialog> : null}
    {panel === 'memory' ? <ZenDialog title={copy.memoryTitle} closeLabel={copy.back} onClose={() => setPanel(undefined)}>
      <MemoryPanel account={account} copy={copy} locked={creating || deleting} onClear={() => void erase('all')} />
    </ZenDialog> : null}
  </>;
}

function Action({ label, onClick, disabled }: { label: string; onClick: () => void; disabled: boolean }) {
  return <button type="button" className="min-h-11 rounded-xl px-3 text-left text-body-secondary-strong text-danger hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-danger disabled:opacity-50"
    onClick={onClick} disabled={disabled}>{label}</button>;
}
