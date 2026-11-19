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
        <ul className="catalogue-directory">
          {APPS.map(app => (
            <li key={app.id}>
              <Link to={app.path} className="catalogue-entry" data-app={app.id}>
                <span className="catalogue-entry-icon"><Icon name={app.icon} size={24} filled /></span>
                <span className="catalogue-entry-copy">
                  <strong>{app.title}</strong>
                  <small>{t(app.tagline)}</small>
                </span>
                <Icon name="chevron_right" size={19} className="catalogue-entry-arrow" />
              </Link>
            </li>
          ))}
        </ul>
        <SupportBlock />
      </section>
    </Screen>
  );
}
