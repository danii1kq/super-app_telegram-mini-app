import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { needsRules, useSession, type RulesScope } from '@/app/session';
import { useT } from '@/shared/i18n';
import { AppHeader, Card, PrimaryButton, Screen } from '@/shared/ui';
import { ApiError } from '@/shared/api/client';

export function RulesContent({ scope, required = false }: { scope: RulesScope; required?: boolean }) {
  const t = useT();
  const { me, acceptRules } = useSession();
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const title = t(scope === 'art' ? 'artRules' : 'srunalRules');
  const accepting = required && needsRules(me, scope);

  async function submit() {
    const version = me?.rules?.[`required_${scope}`];
    if (!version || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setError('');
    try {
      await acceptRules(scope, version);
    } catch (cause) {
      setError(cause instanceof ApiError && cause.code === 'rules_version_changed' ? cause.message : t('saveFailed'));
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return <Card className="mt-3 gap-4 p-4">
    <h2 className="text-headline-md text-ink">{title}</h2>
    {accepting && <p className="text-body-secondary text-ink-2">{t('rulesIntro')}</p>}
    <ul className="list-disc space-y-2 pl-5 text-body-secondary text-ink">
      <li>{t('rulesRespect')}</li>
      <li>{t('rulesSafety')}</li>
      {scope === 'art' ? <><li>{t('rulesArtOnly')}</li><li>{t('rulesArtSpoiler')}</li></> : <>
        <li>{t('rulesFeedSexual')}</li>
        <li>{t('rulesNsfwArt')}{!accepting && <> <Link to="/apps/art/rules" className="font-semibold text-accent underline">{t('artRules')}</Link></>}</li>
      </>}
    </ul>
    {error && <p className="text-body-secondary text-danger" role="alert">{error}</p>}
    {accepting && <PrimaryButton full disabled={pending} progress={pending} onClick={() => void submit()}>{t('rulesAccept')}</PrimaryButton>}
  </Card>;
}

export function RulesPage({ scope, required = false }: { scope: RulesScope; required?: boolean }) {
  const t = useT();
  const navigate = useNavigate();
  const header = required && scope === 'srunal' ? undefined : (
    <AppHeader title={t(scope === 'art' ? 'artRules' : 'srunalRules')} onBack={() => navigate(scope === 'art' ? '/apps' : '/profile')} />
  );
  return <Screen header={header} reading><RulesContent scope={scope} required={required} /></Screen>;
}
