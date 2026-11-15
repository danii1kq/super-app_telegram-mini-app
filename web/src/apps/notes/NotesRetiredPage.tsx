import { useNavigate } from 'react-router-dom';
import { AppHeader, EmptyState, PrimaryButton, Screen } from '@/shared/ui';
import { useT } from '@/shared/i18n';

/**
 * SruNotes is retired: the catalogue no longer lists it and the app is replaced
 * by SruWork. Old links land here instead of a working editor, so nothing can
 * create or edit notes through the remaining public entry points. Stored notes
 * are left untouched.
 */
export function NotesRetiredPage() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <Screen header={<AppHeader title="SruNotes" onBack={() => navigate('/apps')} leadingIcon="sticky_note_2" />}>
      <div className="pt-6">
        <EmptyState
          icon="block"
          title={t('notesRetired')}
          text={t('notesRetiredHint')}
          action={<PrimaryButton onClick={() => navigate('/apps', { replace: true })}>{t('backToApps')}</PrimaryButton>}
        />
      </div>
    </Screen>
  );
}
