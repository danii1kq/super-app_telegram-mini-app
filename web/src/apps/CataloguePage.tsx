import { Link } from 'react-router-dom';
import { APPS } from '@/app/registry';
import { SupportBlock } from './SupportBlock';
import { AppHeader, Icon, Screen } from '@/shared/ui';
import { useT } from '@/shared/i18n';
import './catalogue.css';

export function CataloguePage() {
  const t = useT();

  return (
    <Screen header={<AppHeader title="SruNal" leadingIcon="apps" />}>
      <section className="catalogue">
        <h2>{t('apps')}</h2>
        <div className="catalogue-grid">
          {APPS.map(app => (
            <Link key={app.id} to={app.path} className="catalogue-tile" data-app={app.id}>
              {app.id === 'game' && <img className="catalogue-game-art" src="/aura/silent-warden.webp" alt="" width={1254} height={1254} />}
              <span className="catalogue-tile-icon"><Icon name={app.icon} size={22} /></span>
              <Icon name="north_east" size={17} className="catalogue-tile-arrow" />
              <span className="catalogue-tile-copy">
                <strong>{app.title}</strong>
                <small>{t(app.tagline)}</small>
              </span>
            </Link>
          ))}
          <SupportBlock />
        </div>
      </section>
    </Screen>
  );
}
