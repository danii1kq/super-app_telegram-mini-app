import { Link } from 'react-router-dom';
import { Icon } from '@/shared/ui';
import { useT } from '@/shared/i18n';

export function SupportBlock() {
  const t = useT();

  return (
    <Link to="/support" className="catalogue-support">
      <span className="catalogue-support-icon"><Icon name="handshake" size={22} /></span>
      <span className="catalogue-copy">
        <strong>{t('supportTitle')}</strong>
        <small>{t('supportButtonHint')}</small>
      </span>
      <Icon name="chevron_right" size={19} className="text-ink-2" />
    </Link>
  );
}
