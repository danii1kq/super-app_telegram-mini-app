import { lazy, Suspense, useState } from 'react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useI18n } from '@/shared/i18n';
import { AppHeader, Banner, Card, Icon, PrimaryButton, Screen, SecondaryButton } from '@/shared/ui';
import { useZenAccept, useZenConsent } from './api';
import { CrisisHelp, HelpButton } from './CrisisHelp';
import { OfflinePractice, PracticeButton } from './OfflinePractice';
import { ZenLoading } from './ZenLoading';
import { zenCopy } from './copy';

const ZenChatPage = lazy(() => import('./pages/ZenChatPage'));

function ZenConsentPage() {
  const { me } = useSession();
  const { lang } = useI18n();
  const copy = zenCopy[lang];
  const navigate = useNavigate();
  const [help, setHelp] = useState(false);
  const [practice, setPractice] = useState(false);
  const consent = useZenConsent(me?.id);
  const accept = useZenAccept(me?.id);
  if (consent.isPending) return <ZenLoading />;
  const terms = consent.data;
  if (terms?.accepted && terms.version >= terms.required_version && !help && !practice) {
    return <Suspense fallback={<ZenLoading />}><ZenChatPage key={me?.id} consent={terms} /></Suspense>;
  }

  return <Screen header={<AppHeader title={<span className="inline-flex items-center gap-2">SruZen <small className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning">{copy.alpha}</small></span>} leadingIcon="chat_bubble" onBack={() => navigate('/apps')} />}>
    {help ? <CrisisHelp copy={copy} onClose={() => setHelp(false)} /> : practice ? <OfflinePractice copy={copy} onClose={() => setPractice(false)} /> :
      <div className="mx-auto flex w-full max-w-lg flex-col gap-3 py-4">
        {consent.isError ? <Banner tone="danger" icon="error" title={copy.loadFailed} action={<SecondaryButton onClick={() => void consent.refetch()}>{copy.retry}</SecondaryButton>} /> : null}
        {terms && <Card className="gap-3 p-4">
          <div className="grid gap-1">
            <h2 className="text-headline-md text-ink">{copy.consentTitle}</h2>
            <p className="text-body-secondary text-ink">{copy.intro}</p>
          </div>
          <p className="text-body-secondary text-ink-2">{copy.aiLimit}</p>
          <p className="text-body-secondary text-ink-2">{terms.generation_enabled && !terms.test_adapter ? copy.provider : terms.test_adapter ? copy.testMode : copy.generationOff}</p>
          <details className="rounded-xl bg-neutral-soft px-3">
            <summary className="min-h-11 cursor-pointer content-center py-2 text-body-secondary-strong text-ink">{copy.termsDetails}</summary>
            <div className="grid gap-2 border-t border-line py-3 text-body-secondary text-ink-2">
              {(!terms.generation_enabled || terms.test_adapter) ? <p>{copy.provider}</p> : null}
              <p>{copy.humanLimit}</p>
              <p>{copy.visibility}</p>
              <p>{copy.retention}</p>
              <p>{copy.minors}</p>
            </div>
          </details>
          {accept.isError ? <Banner tone="danger" icon="error" title={copy.failed} /> : null}
          <PrimaryButton full progress={accept.isPending} onClick={() => accept.mutate(terms.required_version)}><Icon name="check" size={20} />{copy.agree}</PrimaryButton>
        </Card>}
        <HelpButton copy={copy} onClick={() => setHelp(true)} />
        <PracticeButton copy={copy} onClick={() => setPractice(true)} />
      </div>
    }
  </Screen>;
}

/** The chat chunk is below the consent boundary, never in Feed or warm-up. */
export default function ZenRoutes() {
  return <Routes><Route index element={<ZenConsentPage />} /></Routes>;
}
