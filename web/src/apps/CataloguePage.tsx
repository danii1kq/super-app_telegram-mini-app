import type { CSSProperties } from 'react';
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
    <Screen header={<AppHeader title="SruNal" leadingIcon="apps" root />}>
      <section className="catalogue">
        <h2>{t('apps')}</h2>
        <ul className="catalogue-grid">
          {APPS.map((app, index) => (
            <li key={app.id} className="stagger-item" style={{ '--stagger-index': index } as CSSProperties}>
              <Link to={app.path} className="catalogue-card press" data-app={app.id}>
                <span className="catalogue-card-art">
                  <Icon name={CARD_MOTIFS[app.id]} size={72} className="catalogue-card-motif" />
                  <span className="catalogue-card-icon"><Icon name={app.icon} size={24} filled /></span>
                  <Icon name="north_east" size={17} className="catalogue-card-arrow" />
                </span>
                <span className="catalogue-copy">
                  <strong>{app.title}</strong>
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
