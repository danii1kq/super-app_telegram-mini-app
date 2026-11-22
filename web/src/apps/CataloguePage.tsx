import { Link } from 'react-router-dom';
import { APPS, type AppId } from '@/app/registry';
import { SupportBlock } from './SupportBlock';
import { AppHeader, Icon, Screen } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import './catalogue.css';

const CARD_MOTIFS: Record<AppId, string> = {
  game: 'auto_awesome',
  tinder: 'favorite',
  doc: 'edit_note',
  work: 'handshake',
  split: 'groups',
  pulse: 'schedule',
  skid: 'percent',
  art: 'edit',
};

export function CataloguePage() {
  const t = useT();

  return (
    <Screen header={<AppHeader title="SruNal" leadingIcon="apps" />} bottomSpace>
      <section className="catalogue">
        <h2>{t('apps')}</h2>
        <ul className="catalogue-grid">
          {APPS.map(app => (
            <li key={app.id}>
              <Link to={app.path} className="catalogue-card" data-app={app.id}>
                <span className="catalogue-card-top">
                  <Icon name={CARD_MOTIFS[app.id]} size={76} className="catalogue-card-motif" />
                  <span className="catalogue-card-icon"><Icon name={app.icon} size={24} /></span>
                </span>
                <span className="catalogue-copy">
                  <span className="catalogue-card-name">
                    <strong>{app.title}</strong>
                    <Icon name="arrow_forward" size={16} className="catalogue-card-arrow" />
                  </span>
                  <small>{t(app.tagline)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <SupportBlock />
      </section>
    </Screen>
  );
}
