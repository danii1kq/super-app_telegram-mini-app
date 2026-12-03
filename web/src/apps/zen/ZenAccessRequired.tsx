import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '@/shared/i18n';
import { useSession } from '@/app/session';
import { deviceStorage } from '@/shared/telegram/sdk';
import { zenDraftKey } from './draft';
import { AppHeader, Banner, Card, Screen, SecondaryButton } from '@/shared/ui';
import { deleteZenData } from './api';
import { zenCopy } from './copy';

export default function ZenAccessRequired() {
  const { me } = useSession();
  const { lang, t } = useI18n();
  const copy = zenCopy[lang];
  const navigate = useNavigate();
  const pending = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<'all' | 'consent' | 'error'>();
  useEffect(() => () => pending.current?.abort(), []);

  const erase = async (scope: 'all' | 'consent') => {
    if (pending.current || !window.confirm(scope === 'all' ? copy.confirmClear : copy.confirmRevoke)) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setResult(undefined);
    try {
      await deleteZenData(scope, '', controller.signal);
      if (!controller.signal.aborted) {
        if (me) deviceStorage.remove(zenDraftKey(me.id));
        setResult(scope);
      }
    } catch {
      if (!controller.signal.aborted) setResult('error');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return <Screen header={<AppHeader title="SruZen" leadingIcon="chat_bubble" onBack={() => navigate('/apps')} />}>
    <div className="mx-auto grid w-full max-w-lg gap-3 py-4">
      <Banner tone="info" icon="lock" title={copy.accessClosed}>{copy.accessHint}</Banner>
      <Card className="gap-2 p-4">
        <h2 className="text-body-strong">{copy.privacyActions}</h2>
        <SecondaryButton full disabled={busy} onClick={() => void erase('all')}>{copy.clear}</SecondaryButton>
        <SecondaryButton full disabled={busy} onClick={() => void erase('consent')}>{copy.revoke}</SecondaryButton>
        {result === 'error' ? <p role="alert" className="text-body-secondary text-danger">{copy.deleteFailed}</p> : null}
        {result === 'all' || result === 'consent' ? <p role="status" className="text-body-secondary text-ink">{result === 'all' ? copy.cleared : copy.revoked}</p> : null}
      </Card>
      <SecondaryButton full onClick={() => navigate('/apps')}>{t('apps')}</SecondaryButton>
    </div>
  </Screen>;
}
