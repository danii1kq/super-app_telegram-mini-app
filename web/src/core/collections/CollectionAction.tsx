import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useT } from '@/shared/i18n';
import { BackButton } from '@/shared/telegram/hooks';
import { FieldError, Icon } from '@/shared/ui';
import { useFeedback } from '@/shared/ui/toast';
import { CollectionNameForm } from './CollectionNameForm';
import { collectionFolderLimit, collectionItemLimit, collectionRefKey, type CollectionRef } from './model';
import { collectionsKey, readCollections, updateCollections } from './storage';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';

type Props = { owner: string; item: CollectionRef; saved: boolean; onSave: () => Promise<unknown>; disabled?: boolean; className?: string };

export function CollectionAction(props: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" onClick={() => setOpen(true)} disabled={props.disabled} aria-haspopup="dialog"
      title={t('collectionsAdd')} aria-label={t('collectionsAdd')}
      className={props.className ?? 'motion-tap relative z-10 grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-neutral-soft focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50'}>
      <Icon name="collections" size={20} />
    </button>
    {open && <CollectionPicker key={props.owner} {...props} close={() => setOpen(false)} />}
  </>;
}

function CollectionPicker({ owner, item, saved, onSave, close }: Props & { close: () => void }) {
  useDeviceKeys(collectionsKey(owner));
  const t = useT();
  const feedback = useFeedback();
  const dialog = useRef<HTMLDialogElement>(null);
  const saving = useRef(false);
  const [folders] = useState(() => readCollections(owner));
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = collectionRefKey(item);

  useEffect(() => {
    const node = dialog.current!;
    const active = document.activeElement;
    node.showModal();
    return () => {
      node.close();
      if (active instanceof HTMLElement && active.isConnected) active.focus({ preventScroll: true });
    };
  }, []);

  const dismiss = () => { if (!saving.current) close(); };
  const add = async (folderId?: string, name?: string) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError('');
    try {
      if (!saved) await onSave();
    } catch {
      setError(t('saveFailed'));
      saving.current = false;
      setBusy(false);
      return;
    }
    try {
      updateCollections(owner, current => {
        if (name && current.length < collectionFolderLimit) return [...current, { id: crypto.randomUUID(), name, items: [item] }];
        if (!current.some(folder => folder.id === folderId && folder.items.length < collectionItemLimit)) {
          throw new Error('Collection is unavailable or full');
        }
        return current.map(folder => folder.id === folderId && !folder.items.some(ref => collectionRefKey(ref) === key)
          ? { ...folder, items: [item, ...folder.items] } : folder);
      });
      feedback(t('collectionsAdded'));
      close();
    } catch {
      setError(t('collectionsStorageError'));
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return createPortal(<dialog ref={dialog} aria-label={t('collectionsAdd')} className="report-sheet motion-dialog" data-no-pull-refresh
    onCancel={event => { event.preventDefault(); dismiss(); }}
    onClick={event => { if (event.target === event.currentTarget) dismiss(); }}>
    <BackButton onClick={dismiss} />
    <div className="grid gap-3 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-headline-md text-ink">{t('collectionsAdd')}</h2>
        <button type="button" onClick={dismiss} aria-label={t('close')} disabled={busy} className="grid size-11 place-items-center text-ink-2">
          <Icon name="close" />
        </button>
      </div>
      {folders.length > 0 && <ul className="max-h-[40dvh] divide-y divide-line overflow-auto rounded-xl bg-neutral-soft/50">
        {folders.map(folder => {
          const contains = folder.items.some(ref => collectionRefKey(ref) === key);
          const full = folder.items.length >= collectionItemLimit;
          return <li key={folder.id}>
            <button type="button" onClick={() => void add(folder.id)} disabled={busy || contains || full}
              className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left text-body-strong text-ink hover:bg-neutral-soft disabled:text-ink-2">
              <Icon name="bookmark" size={19} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{folder.name}</span>
              {contains ? <Icon name="check" size={19} className="text-accent" /> : full ? <span className="text-caption">{t('collectionsItemLimit')}</span> : <Icon name="add" size={19} />}
            </button>
          </li>;
        })}
      </ul>}
      {creating || folders.length === 0 ? <CollectionNameForm busy={busy} submit={name => void add(undefined, name)}
        onCancel={folders.length ? () => setCreating(false) : undefined} /> : <button type="button"
        className="flex min-h-11 items-center gap-2 rounded-xl px-3 text-body-strong text-accent disabled:text-ink-2"
        onClick={() => setCreating(true)} disabled={busy || folders.length >= collectionFolderLimit}>
        <Icon name="add" size={20} />{t(folders.length < collectionFolderLimit ? 'collectionsNew' : 'collectionsFolderLimit')}
      </button>}
      {error && <p role="alert"><FieldError>{error}</FieldError></p>}
    </div>
  </dialog>, document.body);
}
