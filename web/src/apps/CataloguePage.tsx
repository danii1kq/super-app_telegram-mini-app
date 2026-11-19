import { useNavigate } from 'react-router-dom';
import { APPS } from '@/app/registry';
import { SupportBlock } from './SupportBlock';
import { AppHeader, BetaBadge, Icon, Screen } from '@/shared/ui';
import { useT } from '@/shared/i18n';

/**
 * Catalogue: apps as cards with an icon and a name.
 *
 * A grid of two columns, the way a launcher looks on a phone. Each card is the
 * whole tap target, so the name is never the only thing that opens the app.
 * The support block sits under the grid and scrolls with it.
 */
export function CataloguePage() {
  const navigate = useNavigate();
  const t = useT();

  return (
    <Screen header={<AppHeader title={t('apps')} leadingIcon="apps" />}>
      <div className="grid auto-rows-fr grid-cols-2 gap-3 pt-2 md:grid-cols-3 xl:grid-cols-6">
        {APPS.map((app) => (
          <button
            key={app.id}
            type="button"
            onClick={() => navigate(app.path)}
            className="flex h-full flex-col items-start gap-2 rounded-[18px] bg-surface p-4 text-left transition active:scale-[0.98]"
          >
            <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-accent-soft text-accent">
              <Icon name={app.icon} size={26} className="leading-none" />
            </span>
            <span className="flex flex-wrap items-center gap-2 text-body-strong text-ink">{app.title}{app.id === 'art' && <BetaBadge />}</span>
            <span className="line-clamp-2 min-h-[2.25rem] text-caption text-ink-2">{t(app.tagline)}</span>
          </button>
        ))}
      </div>

      <SupportBlock />
    </Screen>
  );
}
