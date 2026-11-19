import { useNavigate } from 'react-router-dom';
import { RELEASES } from './changelog';
import { useI18n } from '@/shared/i18n';
import { AppHeader, Card, Icon, Screen, SectionLabel } from '@/shared/ui';

/**
 * What's new: a short, honest list of what a person can actually notice.
 *
 * Entries are written by hand in changelog.ts. Internal details never land here.
 */
export function ChangelogPage() {
  const navigate = useNavigate();
  const { lang, t } = useI18n();

  return (
    <Screen header={<AppHeader title={t('changelogTitle')} onBack={() => navigate('/profile')} leadingIcon="new_releases" />} bottomSpace>
      <div className="flex flex-col gap-2 pt-3">
        {RELEASES.map((release) => (
          <section key={release.version} className="flex flex-col gap-1.5">
            <SectionLabel>
              <span className="flex items-baseline gap-2 normal-case">
                <span className="text-accent">v{release.version}</span>
                <span className="text-ink-2">{release.date}</span>
              </span>
            </SectionLabel>
            <Card className="gap-3 p-4">
              <Group title={t('changelogAdded')} icon="add_circle" tone="text-success" notes={release.added} lang={lang} />
              <Group title={t('changelogFixed')} icon="check_circle" tone="text-accent" notes={release.fixed} lang={lang} />
              <Group title={t('changelogRemoved')} icon="remove_circle" tone="text-danger" notes={release.removed} lang={lang} />
            </Card>
          </section>
        ))}
        <p className="px-1 pt-2 text-caption text-ink-2">{t('changelogNote')}</p>
      </div>
    </Screen>
  );
}

/** One group of changes. An empty group is not drawn at all. */
function Group({ title, icon, tone, notes, lang }: {
  title: string;
  icon: string;
  tone: string;
  notes?: Record<typeof lang, string>[];
  lang: 'ru' | 'kk' | 'en';
}) {
  if (!notes?.length) return null;
  return (
    <div className="flex flex-col gap-1.5">
      <div className={`flex items-center gap-1.5 ${tone}`}>
        <Icon name={icon} size={17} />
        <span className="text-body-secondary-strong">{title}</span>
      </div>
      <ul className="flex flex-col gap-1 pl-1">
        {notes.map((note, index) => (
          <li key={index} className="flex gap-2 text-body-secondary text-ink">
            <span className={`pt-2 text-caption ${tone}`}>•</span>
            <span className="min-w-0 flex-1 break-words">{note[lang]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
