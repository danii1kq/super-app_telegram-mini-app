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
        <ul className="catalogue-grid">
          {APPS.map(app => (
            <li key={app.id}>
              <Link to={app.path} className="catalogue-card" data-app={app.id}>
                <span className="catalogue-card-top">
                  <span className="catalogue-card-icon"><Icon name={app.icon} size={27} /></span>
                  <Icon name="chevron_right" size={18} className="catalogue-card-arrow" />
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
