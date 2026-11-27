import { useId, useState } from 'react';
import { useT } from '@/shared/i18n';
import { PrimaryButton, SecondaryButton } from '@/shared/ui';
import { collectionNameLimit } from './model';

export function CollectionNameForm({ initial = '', submit, onCancel, busy }: {
  initial?: string; submit: (name: string) => void; onCancel?: () => void; busy?: boolean;
}) {
  const t = useT();
  const id = useId();
  const [name, setName] = useState(initial);
  return <form className="flex min-w-0 flex-col gap-3" onSubmit={event => {
    event.preventDefault();
    if (name.trim() && !busy) submit(name.trim());
  }}>
    <label htmlFor={id} className="text-caption text-ink-2">{t('collectionsName')}</label>
    <input id={id} value={name} onChange={event => setName(event.target.value)} maxLength={collectionNameLimit}
      required disabled={busy} className="min-h-11 w-full rounded-xl bg-neutral-soft px-3 text-body text-ink focus-visible:outline-2 focus-visible:outline-accent" />
    <div className="flex flex-wrap justify-end gap-2">
      {onCancel && <SecondaryButton disabled={busy} onClick={onCancel}>{t('cancel')}</SecondaryButton>}
      <PrimaryButton type="submit" disabled={!name.trim() || name.trim() === initial} progress={busy}>
        {t(initial ? 'save' : 'collectionsNew')}
      </PrimaryButton>
    </div>
  </form>;
}
