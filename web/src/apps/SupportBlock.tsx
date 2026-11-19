import { Link } from 'react-router-dom';
import { Icon } from '@/shared/ui';
import { useT } from '@/shared/i18n';

export function SupportBlock() {
  const t = useT();

  return (
    <Link to="/support" className="catalogue-tile catalogue-support">
      <span className="catalogue-tile-icon"><Icon name="handshake" size={22} /></span>
      <Icon name="north_east" size={17} className="catalogue-tile-arrow" />
      <span className="catalogue-tile-copy">
        <strong>{t('supportTitle')}</strong>
        <small>{t('supportButtonHint')}</small>
      </span>
    </Link>
  );
}
