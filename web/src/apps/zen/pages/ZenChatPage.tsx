import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { ApiError } from '@/shared/api/client';
import { useI18n } from '@/shared/i18n';
import { deviceStorage } from '@/shared/telegram/sdk';
import { AppHeader, Banner, Card, Icon, PrimaryButton, Screen, SecondaryButton, Skeleton } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { useZenClear, useZenHistory, useZenSend, type ZenConsent } from '../api';
import { CrisisHelp, HelpButton } from '../CrisisHelp';
import { OfflinePractice, PracticeButton } from '../OfflinePractice';
import { zenCopy } from '../copy';
import { parseZenDraft, zenDraftKey } from '../draft';
import { ReportDialog } from '../ReportDialog';
import type { ZenMessage } from '../api';

export default function ZenChatPage({ consent }: { consent: ZenConsent }) {
  const { me } = useSession();
  const { lang } = useI18n();
  const copy = zenCopy[lang];
  const navigate = useNavigate();
  const feedback = useFeedback();
  const accountId = me?.id ?? '';
  const draftKey = accountId ? zenDraftKey(accountId) : '';
  const [initial] = useState(() => parseZenDraft(draftKey ? deviceStorage.get(draftKey) : null));
  const [draft, setDraft] = useState(initial?.text ?? '');
  const [clientId, setClientId] = useState(initial?.clientId ?? crypto.randomUUID());
  const previousAccount = useRef(accountId);
  useEffect(() => {
    if (previousAccount.current === accountId) return;
    previousAccount.current = accountId;
    const restored = parseZenDraft(draftKey ? deviceStorage.get(draftKey) : null);
    setDraft(restored?.text ?? '');
    setClientId(restored?.clientId ?? crypto.randomUUID());
    setReportPair(null);
    setFailed(false);
    setCrisis(false);
  }, [accountId, draftKey]);
  const [help, setHelp] = useState(false);
  const [practice, setPractice] = useState(false);
  const [crisis, setCrisis] = useState(false);
  const [failed, setFailed] = useState(false);
  const [reportPair, setReportPair] = useState<{ user: ZenMessage; assistant: ZenMessage } | null>(null);
  const sending = useRef(false);
  const history = useZenHistory(accountId, consent.accepted);
  const send = useZenSend(accountId);
  const clear = useZenClear(accountId, false);
  const revoke = useZenClear(accountId, true);

  useEffect(() => {
    if (!draftKey) return;
    if (draft) deviceStorage.set(draftKey, JSON.stringify({ text: draft, clientId, at: Date.now() }));
    else deviceStorage.remove(draftKey);
  }, [clientId, draft, draftKey]);

  const submit = async () => {
    const text = draft.trim();
    if (!text || sending.current) return;
    sending.current = true;
    setFailed(false);
    setCrisis(false);
    const snapshot = draft;
    try {
      const result = await send.mutateAsync({ text, language: lang, clientId });
      setCrisis(Boolean(result.crisis || result.help));
      if (result.crisis || result.help) setHelp(true);
      if (draft === snapshot) setDraft('');
      setClientId(crypto.randomUUID());
    } catch (error) {
      setFailed(true);
      if (error instanceof ApiError && error.code === 'zen_consent_required') navigate('/apps/zen', { replace: true });
    } finally {
      sending.current = false;
    }
  };

  const erase = async (revokeConsent: boolean) => {
    const question = revokeConsent ? copy.confirmRevoke : copy.confirmClear;
    if (!window.confirm(question)) return;
    try {
      if (revokeConsent) await revoke.mutateAsync();
      else await clear.mutateAsync();
      setDraft('');
      setClientId(crypto.randomUUID());
      if (draftKey) deviceStorage.remove(draftKey);
      feedback(revokeConsent ? copy.revoked : copy.cleared);
      if (revokeConsent) navigate('/apps/zen', { replace: true });
    } catch {
      feedback(copy.failed, 'error');
    }
  };

  return <Screen header={<AppHeader title={<span className="inline-flex items-center gap-2">SruZen <small className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning">{copy.alpha}</small></span>} leadingIcon="psychology" onBack={() => navigate('/apps/zen')} />}>
    {help ? <CrisisHelp copy={copy} onClose={() => setHelp(false)} /> : practice ? <OfflinePractice copy={copy} onClose={() => setPractice(false)} /> : <div className="flex flex-col gap-3 py-3" data-no-pull-refresh>
      {crisis ? <Banner tone="danger" icon="support_agent" title={copy.crisisDetected} /> : null}
      <Banner tone="info" icon={consent.test_adapter ? 'science' : 'info'} title={consent.test_adapter ? copy.testMode : consent.generation_enabled ? copy.aiLimit : copy.generationOff} />
      <Card className="gap-2 p-4">
        <h2 className="text-body-strong text-ink">{copy.materials}</h2>
        <p className="text-body-secondary text-ink-2">{copy.materialOne}</p>
        <p className="text-body-secondary text-ink-2">{copy.materialTwo}</p>
        <p className="text-body-secondary text-ink-2">{copy.materialThree}</p>
      </Card>
      <HelpButton copy={copy} onClick={() => setHelp(true)} />
      <PracticeButton copy={copy} onClick={() => setPractice(true)} />
      <section aria-label={copy.title} className="flex flex-col gap-2" aria-live="polite">
        {history.isLoading ? <Skeleton className="h-24 rounded-xl" /> : null}
        {history.isError ? <Banner tone="warning" icon="history" title={copy.failed} /> : null}
        {history.data?.length === 0 ? <p className="px-2 py-3 text-body-secondary text-ink-2">{copy.empty}</p> : null}
        {history.data?.map((message, index) => <div key={message.id} className={`flex max-w-[94%] flex-col ${message.role === 'user' ? 'self-end items-end' : 'self-start items-start'}`}>
          <article className="w-full whitespace-pre-wrap break-words rounded-2xl px-4 py-3 text-body-lg">
            <span className="mb-1 block text-caption font-semibold text-ink-2">{message.role === 'user' ? copy.you : copy.assistant}</span>
            {message.text}
            <time dateTime={message.created_at} className="mt-1 block text-[11px] text-hint">{new Date(message.created_at).toLocaleString(lang)}</time>
          </article>
          {message.role === 'assistant' ? <button type="button" className="inline-flex min-h-11 items-center gap-1 px-2 text-caption text-ink-2" onClick={() => {
            const user = [...history.data!.slice(0, index)].reverse().find(item => item.role === 'user');
            if (user) setReportPair({ user, assistant: message });
          }}><Icon name="report" size={16} />{copy.report}</button> : null}
        </div>)}
      </section>
      {failed ? <Banner tone="danger" icon="error" title={copy.failed} /> : null}
      <form className="flex flex-col gap-2 rounded-2xl border border-line bg-surface p-3" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label htmlFor="zen-message" className="sr-only">{copy.placeholder}</label>
        <textarea id="zen-message" value={draft} onChange={event => { setDraft(event.target.value); setFailed(false); }} rows={4} maxLength={4000} placeholder={copy.placeholder} disabled={send.isPending} className="min-h-28 w-full resize-none bg-transparent text-body-lg text-ink outline-none placeholder:text-hint" />
        <div className="flex items-center justify-between gap-2">
          <span className="text-caption text-hint">{copy.historyHint}</span>
          <PrimaryButton type="submit" disabled={!draft.trim() || !consent.generation_enabled} progress={send.isPending}><Icon name="send" size={18} />{copy.send}</PrimaryButton>
        </div>
      </form>
      <div className="flex flex-wrap gap-2">
        <SecondaryButton onClick={() => void erase(false)} disabled={clear.isPending || revoke.isPending}>{copy.clear}</SecondaryButton>
        <SecondaryButton onClick={() => void erase(true)} disabled={clear.isPending || revoke.isPending}>{copy.revoke}</SecondaryButton>
      </div>
    </div>}
    {reportPair ? <ReportDialog pair={reportPair} copy={copy} onClose={() => setReportPair(null)} /> : null}
  </Screen>;
}
