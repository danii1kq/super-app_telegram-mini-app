import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';

/** One account-wide announcement; the session owns persistence and retries. */
export function PlukLaunchCard() {
  const t = useT();
  const navigate = useNavigate();
  const { dismissPlukLaunch } = useSession();

  return (
    <section aria-label={t('plukLaunchTitle')} className="relative flex min-h-14 items-center gap-2 rounded-[16px] border border-line/70 bg-surface py-2 pl-3 pr-1">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
        <Icon name="water" size={21} />
      </span>
      <h2 className="min-w-0 flex-1 text-body-strong text-ink">{t('plukLaunchTitle')}</h2>
      <button
        type="button"
        className="min-h-10 shrink-0 rounded-xl bg-accent-soft px-3 text-caption font-semibold text-accent focus-visible:outline-2 focus-visible:outline-accent"
        onClick={() => {
          dismissPlukLaunch();
          navigate('/apps/game/pluk');
        }}
      >{t('plukLaunchAction')}</button>
      <button
        type="button"
        aria-label={t('plukLaunchDismiss')}
        className="grid size-10 shrink-0 place-items-center rounded-xl text-ink-2 focus-visible:outline-2 focus-visible:outline-accent"
        onClick={dismissPlukLaunch}
      ><Icon name="close" size={19} /></button>
    </section>
  );
}
