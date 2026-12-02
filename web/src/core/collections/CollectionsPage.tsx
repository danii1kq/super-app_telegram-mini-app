import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { api, ApiError } from '@/shared/api/client';
import { useT } from '@/shared/i18n';
import { showConfirm } from '@/shared/telegram/sdk';
import { AppHeader, Banner, Card, EmptyState, Icon, Screen, SecondaryButton } from '@/shared/ui';
import { CollectionNameForm } from './CollectionNameForm';
import {
  collectionFolderLimit, collectionPageSize, collectionRefKey, withoutCollectionRef,
  type CollectionFolder, type CollectionRef, type CollectionSource,
} from './model';
import { collectionsKey, readCollections, updateCollections } from './storage';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';

type Item = { id: string; author: string; title: string; sensitive?: boolean };

const controls = 'motion-tap grid size-11 shrink-0 place-items-center rounded-xl text-ink-2 hover:bg-neutral-soft focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40';

export function CollectionsPage() {
  const { me } = useSession();
  return me ? <UserCollections key={me.id} owner={me.id} /> : null;
}

function UserCollections({ owner }: { owner: string }) {
  useDeviceKeys(collectionsKey(owner));
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const [folders, setFolders] = useState(() => readCollections(owner));
  const [form, setForm] = useState<'new' | 'rename'>();
  const [error, setError] = useState('');
  const deleting = useRef(false);
  const folder = folders.find(item => item.id === params.get('folder'));
  const origin = location.state?.collectionsOrigin === 'art' ? '/apps/art?mode=saved' : '/feed?view=saved';

  const setView = (next?: string, page = 1) => {
    setForm(undefined);
    setError('');
    setParams(next ? { folder: next, ...(page > 1 && { page: String(page) }) } : {}, {
      replace: Boolean(folder && next === folder.id), state: location.state,
    });
  };

  const update = (apply: (current: CollectionFolder[]) => CollectionFolder[]) => {
    setError('');
    try {
      setFolders(updateCollections(owner, apply));
      return true;
    } catch {
      setError(t('collectionsStorageError'));
      return false;
    }
  };

  const create = (name: string) => {
    const id = crypto.randomUUID();
    if (update(current => {
      if (current.length >= collectionFolderLimit) throw new Error('Collection folder limit reached');
      return [...current, { id, name, items: [] }];
    })) setView(id);
  };

  const rename = (name: string) => {
    if (update(current => current.map(item => item.id === folder?.id ? { ...item, name } : item))) setForm(undefined);
  };

  const removeFolder = async () => {
    if (!folder || deleting.current) return;
    deleting.current = true;
    try {
      if (await showConfirm(t('collectionsDeleteConfirm'))
        && update(current => current.filter(item => item.id !== folder.id))) setView();
    } finally {
      deleting.current = false;
    }
  };

  const maxPage = Math.max(1, Math.ceil((folder?.items.length ?? 0) / collectionPageSize));
  const page = Math.max(1, Math.min(maxPage, Number.parseInt(params.get('page') ?? '1', 10) || 1));
  return <Screen header={<AppHeader title={folder?.name ?? t('collectionsTitle')} leadingIcon="bookmark"
    onBack={() => folder ? setView() : navigate(origin)} />} reading>
    <div className="mx-auto grid w-full max-w-[680px] gap-3 pt-3 md:gap-4 md:pt-5">
      {error && <Banner tone="danger" icon="error" title={error} />}
      {folder ? <>
        <div className="flex flex-wrap justify-end gap-2">
          <SecondaryButton onClick={() => setForm(form === 'rename' ? undefined : 'rename')}>{t('collectionsRename')}</SecondaryButton>
          <button type="button" className={`${controls} text-danger`} title={t('collectionsDelete')}
            aria-label={t('collectionsDelete')} onClick={() => void removeFolder()}><Icon name="delete_outline" size={20} /></button>
        </div>
        {form === 'rename' && <Card className="p-4"><CollectionNameForm key={folder.id} initial={folder.name}
          submit={rename} onCancel={() => setForm(undefined)} /></Card>}
        <FolderItems owner={owner} items={folder.items.slice((page - 1) * collectionPageSize, page * collectionPageSize)}
          onRemove={ref => update(current => withoutCollectionRef(current, ref, folder.id))} />
        {maxPage > 1 && <div className="flex items-center justify-center gap-3 text-caption text-ink-2">
          <button type="button" onClick={() => setView(folder.id, page - 1)} disabled={page === 1}
            aria-label={t('collectionsPreviousPage')} className={controls}><Icon name="chevron_left" /></button>
          <span>{page} / {maxPage}</span>
          <button type="button" onClick={() => setView(folder.id, page + 1)} disabled={page === maxPage}
            aria-label={t('collectionsNextPage')} className={controls}><Icon name="chevron_right" /></button>
        </div>}
      </> : <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-body-secondary text-ink-2">{t('collectionsDevice')}</p>
          {form !== 'new' && folders.length > 0 && <SecondaryButton onClick={() => setForm('new')}
            disabled={folders.length >= collectionFolderLimit}>{t('collectionsNew')}</SecondaryButton>}
        </div>
        {folders.length === 0 && form !== 'new' && <Card><EmptyState icon="bookmark" title={t('collectionsEmpty')}
          action={<SecondaryButton onClick={() => setForm('new')}>{t('collectionsNew')}</SecondaryButton>} /></Card>}
        {form === 'new' && <Card className="p-4"><CollectionNameForm submit={create} onCancel={() => setForm(undefined)} /></Card>}
        {folders.length >= collectionFolderLimit && <p className="text-caption text-ink-2">{t('collectionsFolderLimit')}</p>}
        {folders.length > 0 && <Card>
          <ul className="divide-y divide-line">
            {folders.map(item => <li key={item.id}>
              <button type="button" onClick={() => setView(item.id)} className="flex min-h-13 w-full items-center gap-3 rounded-xl px-4 py-2 text-left hover:bg-neutral-soft focus-visible:ring-2 focus-visible:ring-accent">
                <Icon name="bookmark" className="shrink-0 text-accent" size={20} />
                <span className="min-w-0 flex-1 text-body-strong text-ink [overflow-wrap:anywhere]">{item.name}</span>
                <span className="text-caption text-ink-2">{item.items.length}</span>
                <Icon name="chevron_right" className="text-ink-2" size={18} />
              </button>
            </li>)}
          </ul>
        </Card>}
      </>}
    </div>
  </Screen>;
}

function useSavedItems(owner: string, source: CollectionSource, refs: CollectionRef[]) {
  const ids = refs.filter(item => item.source === source).map(item => item.id).join(',');
  const prefix = source === 'art' ? '/art' : '';
  return useQuery({
    queryKey: ['collections', owner, source, ids],
    queryFn: async ({ signal }) => {
      const data = await api<{ items: Item[] }>(`${prefix}/feed/saved-items?ids=${ids}`, { signal });
      return new Map(data.items.map(item => [item.id, item]));
    },
    enabled: ids !== '',
    gcTime: 0,
    retry: false,
  });
}

function FolderItems({ owner, items, onRemove }: { owner: string; items: CollectionRef[]; onRemove: (ref: CollectionRef) => void }) {
  const t = useT();
  const feed = useSavedItems(owner, 'feed', items);
  const art = useSavedItems(owner, 'art', items);
  const artRulesRequired = art.error instanceof ApiError && art.error.code === 'rules_required';
  if (!items.length) return <Card><EmptyState icon="bookmark" title={t('collectionsFolderEmpty')} text={t('collectionsFolderHint')} /></Card>;

  return <>
    {feed.isError && <Banner tone="danger" icon="error" title={t('feed')} action={
      <button type="button" onClick={() => void feed.refetch()} className="min-h-11">{t('retry')}</button>
    }>{t('retryConnection')}</Banner>}
    {art.isError && <Banner tone="danger" icon="error" title="SruArt" action={
      artRulesRequired ? <Link to="/apps/art" className="inline-flex min-h-11 items-center">{t('artRules')}</Link>
        : <button type="button" onClick={() => void art.refetch()} className="min-h-11">{t('retry')}</button>
    }>{t(artRulesRequired ? 'artRules' : 'retryConnection')}</Banner>}
    <Card>
      <ul className="divide-y divide-line">
        {items.map(ref => {
          const source = ref.source === 'art' ? art : feed;
          const label = ref.source === 'art' ? 'SruArt' : t('feed');
          const details = source.isSuccess ? source.data.get(ref.id) : undefined;
          const title = details?.sensitive ? t('collectionsSensitive') : details?.title || t('postOpen');
          const path = ref.source === 'art' ? `/apps/art/post/${ref.id}` : `/posts/${ref.id}`;
          return <li key={collectionRefKey(ref)} className="flex min-h-14 items-center gap-2 px-3 py-1">
            {details ? <Link to={path} state={{ fromCollections: true }}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-1 text-ink hover:bg-neutral-soft focus-visible:ring-2 focus-visible:ring-accent">
              <Icon name={ref.source === 'art' ? 'palette' : 'dynamic_feed'} size={19} className="shrink-0 text-accent" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-body-secondary-strong">{title}</span>
                <span className="block truncate text-caption text-ink-2">{label} · {details.author}</span>
              </span>
              <Icon name="chevron_right" size={18} className="text-ink-2" />
            </Link> : <div className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-1 py-1 text-ink-2">
              <Icon name="bookmark" size={19} className="shrink-0" />
              <span>
                <span className="block text-body-secondary">{t(source.isPending ? 'loading' : source.isError ? 'retryConnection' : 'collectionsUnavailable')}</span>
                <span className="block text-caption">{label}</span>
              </span>
            </div>}
            <button type="button" onClick={() => onRemove(ref)} title={t('collectionsRemove')} aria-label={t('collectionsRemove')}
              className={controls}><Icon name="close" size={18} /></button>
          </li>;
        })}
      </ul>
    </Card>
  </>;
}
