import { lazy, Suspense, useState } from 'react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useI18n } from '@/shared/i18n';
import { AppHeader, Banner, Card, Icon, PrimaryButton, Screen, ScreenSkeleton, SecondaryButton, Skeleton } from '@/shared/ui';
import { useZenAccept, useZenConsent } from './api';
import { CrisisHelp, HelpButton } from './CrisisHelp';
import { OfflinePractice, PracticeButton } from './OfflinePractice';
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
  const accepted = Boolean(consent.data?.accepted && consent.data.version >= consent.data.required_version);
  if (accepted && consent.data && !help && !practice) {
    return <Suspense fallback={<ScreenSkeleton />}><ZenChatPage key={me?.id} consent={consent.data} /></Suspense>;
  }

  return <Screen header={<AppHeader title={<span className="inline-flex items-center gap-2">SruZen <small className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[10px] text-warning">{copy.alpha}</small></span>} leadingIcon="psychology" onBack={() => navigate('/apps')} />}>
    {help ? <CrisisHelp copy={copy} onClose={() => setHelp(false)} /> : practice ? <OfflinePractice copy={copy} onClose={() => setPractice(false)} /> : <div className="flex flex-col gap-3 py-3">
      <p className="px-1 text-body-lg text-ink">{copy.intro}</p>
      <HelpButton copy={copy} onClick={() => setHelp(true)} />
      <PracticeButton copy={copy} onClick={() => setPractice(true)} />
      {consent.isLoading ? <Skeleton className="h-64 rounded-2xl" /> : null}
      {consent.isError ? <Banner tone="danger" icon="error" title={copy.loadFailed} action={<SecondaryButton onClick={() => void consent.refetch()}>{copy.retry}</SecondaryButton>} /> : null}
      {consent.data ? <>
        <Card className="gap-4 p-4">
          <h2 className="text-headline-md text-ink">{copy.consentTitle}</h2>
          <p className="text-body-secondary text-ink">{copy.aiLimit}</p>
          <p className="text-body-secondary text-ink">{copy.humanLimit}</p>
          <p className="text-body-secondary text-ink-2">{copy.provider}</p>
          <p className="text-body-secondary text-ink-2">{copy.visibility}</p>
          <p className="text-body-secondary text-ink-2">{copy.retention}</p>
          <p className="text-body-secondary text-ink-2">{copy.minors}</p>
          {consent.data.test_adapter || !consent.data.generation_enabled
            ? <Banner tone="info" icon="science" title={consent.data.test_adapter ? copy.testMode : copy.generationOff} />
            : null}
          {accept.isError ? <Banner tone="danger" icon="error" title={copy.failed} /> : null}
          <PrimaryButton full progress={accept.isPending} onClick={() => accept.mutate(consent.data!.required_version)}><Icon name="check" size={20} />{copy.agree}</PrimaryButton>
          <SecondaryButton full onClick={() => navigate('/apps')}>{copy.back}</SecondaryButton>
        </Card>
        <Card className="gap-3 p-4">
          <h2 className="text-body-strong text-ink">{copy.materials}</h2>
          <p className="text-body-secondary text-ink-2">{copy.materialOne}</p>
          <p className="text-body-secondary text-ink-2">{copy.materialTwo}</p>
          <p className="text-body-secondary text-ink-2">{copy.materialThree}</p>
        </Card>
      </> : null}
      <button type="button" onClick={() => navigate('/apps')} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl text-body-secondary-strong text-accent"><Icon name="arrow_back" size={18} />{copy.back}</button>
    </div>}
  </Screen>;
}

/** The chat chunk is below the consent boundary, never in Feed or warm-up. */
export default function ZenRoutes() {
  return <Routes><Route index element={<ZenConsentPage />} /></Routes>;
}
