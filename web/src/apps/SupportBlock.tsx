import { useNavigate } from 'react-router-dom';
import { Icon } from '@/shared/ui';
import { useT } from '@/shared/i18n';

/**
 * The support entry in the catalogue.
 *
 * One long button, not a payment panel: the catalogue is a launcher, and the
 * ways to pay live on their own screen behind this button.
 */
export function SupportBlock() {
  const t = useT();
  const navigate = useNavigate();

  return (
    <button
      type="button"
      onClick={() => navigate('/support')}
      className="mt-3 flex min-h-14 w-full items-center gap-3 rounded-[14px] bg-surface px-4 py-3 text-left transition active:scale-[0.99]"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
        <Icon name="volunteer_activism" size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-body-strong text-ink">{t('supportTitle')}</span>
        <span className="block text-caption text-ink-2">{t('supportButtonHint')}</span>
      </span>
      <Icon name="chevron_right" size={20} className="shrink-0 text-ink-2" />
    </button>
  );
}