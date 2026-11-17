import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useI18n, useT } from '@/shared/i18n';
import { AppHeader, EmptyState, Icon, Screen, Skeleton } from '@/shared/ui';
import { useToast } from '@/shared/ui/toast';
import { copyText, deviceStorage, haptic, openLink } from '@/shared/telegram/sdk';
import { useNow } from '@/shared/useNow';
import { useSkidCatalog } from './api';
import { activeOffer, almatyDay, discount, filterOffers, listTotal, parseSaved, staleStore, type Offer, type Saved, type Sort, type Store } from './model';
import './skid.css';

function Photo({ offer }: { offer: Offer }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  return offer.image && !failed ? <img src={offer.image} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <span className="skid-photo-fallback"><Icon name="shopping_bag" size={34} /><span>{t('skidNoPhoto')}</span></span>;
}

export function SkidHomePage() {
  const { me } = useSession();
  return <SkidScreen key={me?.id ?? 'preview'} storageKey={`srunal.skid.v1.${me?.id ?? 'preview'}`} />;
}

function SkidScreen({ storageKey }: { storageKey: string }) {
  const t = useT();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const { show } = useToast();
  const catalog = useSkidCatalog();
  const now = useNow(30_000);
  const [saved, setSaved] = useState<Saved>(() => parseSaved(deviceStorage.get(storageKey)));
  const [tab, setTab] = useState<'offers' | 'favorites' | 'list'>('offers');
  const [store, setStore] = useState('all');
  const [kind, setKind] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('discount');
  const [maxPrice, setMaxPrice] = useState('');
  const [manual, setManual] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const locale = lang === 'ru' ? 'ru-RU' : lang === 'kk' ? 'kk-KZ' : 'en-GB';
  const currency = (minor: number) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(minor / 100) + ' ₸';
  const shortDate = (day: string) => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'Asia/Almaty' }).format(new Date(day.length === 10 ? day + 'T12:00:00Z' : day));

  useEffect(() => { deviceStorage.set(storageKey, JSON.stringify(saved)); }, [saved, storageKey]);
  useEffect(() => {
    if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!selected && dialog.current?.open) dialog.current.close();
  }, [selected]);

  const data = catalog.data;
  const active = useMemo(() => data?.offers.filter(offer => activeOffer(offer, now)) ?? [], [data, now]);
  const favorites = active.filter(offer => saved.favorites.includes(offer.id));
  const filtered = useMemo(() => filterOffers(tab === 'favorites' ? active.filter(offer => saved.favorites.includes(offer.id)) : active,
    { store, kind, query, sort, maxPrice: maxPrice.trim() ? Math.round(Number(maxPrice) * 100) : null }, now), [active, saved.favorites, tab, store, kind, query, sort, maxPrice, now]);
  const offer = data?.offers.find(row => row.id === selected);
  const offerStore = data?.stores.find(row => row.id === offer?.store);
  const totals = listTotal(saved.items, data?.offers ?? [], now);
  const completed = saved.items.filter(item => item.checked).length;

  function favorite(id: string) {
    haptic.select();
    setSaved(current => ({ ...current, favorites: current.favorites.includes(id) ? current.favorites.filter(value => value !== id) : [...current.favorites, id].slice(-1000) }));
  }
  function add(offer: Offer) {
    if (saved.items.some(item => item.id === offer.id)) { setSelected(null); setTab('list'); return; }
    if (saved.items.length >= 500) { show(t('skidFull'), 'error'); return; }
    setSaved(current => ({ ...current, items: [...current.items, { id: offer.id, title: offer.title, store: offer.store, checked: false, quantity: 1 }] }));
    haptic.tap(); show(t('skidAddedToast'));
  }
  function reset() { setStore('all'); setKind('all'); setQuery(''); setMaxPrice(''); }
  function ownItem(event: React.FormEvent) {
    event.preventDefault();
    if (!manual.trim()) return;
    if (saved.items.length >= 500) { show(t('skidFull'), 'error'); return; }
    setSaved(current => ({ ...current, items: [...current.items, { id: 'own-' + crypto.randomUUID(), title: manual.trim().slice(0, 300), store: null, checked: false, quantity: 1 }] }));
    setManual(''); haptic.tap();
  }
  async function copyList() {
    const lines = saved.items.map(item => `${item.checked ? '✓' : '☐'} ${item.title} × ${item.quantity}${item.store ? ' · ' + (data?.stores.find(s => s.id === item.store)?.name ?? item.store) : ''}`);
    try { await copyText(['SruSkid · ' + t('skidCity'), ...lines].join('\n')); show(t('skidCopied')); }
    catch { show(t('retryConnection'), 'error'); }
  }
  function priceBlock(item: Offer, large = false) {
    return <div className={`skid-price-block ${large ? 'is-large' : ''}`}>
      {item.kind === 'bonus' ? <><strong>+{new Intl.NumberFormat(locale).format((item.bonus ?? 0) / 100)} {t('skidPoints')}</strong><span>{t('skidBonusLabel')}</span></>
        : item.price !== null ? <><strong>{currency(item.price)}</strong>{item.oldPrice ? <del>{currency(item.oldPrice)}</del> : <span>{t('skidPromotion')}</span>}</>
          : <strong className="skid-promo-title">{t('skidPromotion')}</strong>}
    </div>;
  }
  function catalogCard(source: Store, compact = false) {
    const expired = !!source.catalogEndsAt && source.catalogEndsAt < almatyDay(now);
    return <button type="button" key={source.id} className={`skid-catalog ${compact ? 'is-featured' : ''}`} onClick={() => openLink(expired ? source.url : source.catalogUrl)}>
      <div className="skid-catalog-copy"><strong>{source.name}</strong><span>{source.id === 'small' ? t('skidSmallHint') : expired ? t('skidCatalogExpired') : t('skidCatalog')}</span>
        {source.catalogEndsAt && !expired ? <small>{t('skidUntil')} {shortDate(source.catalogEndsAt)}</small> : null}</div>
      <span className="skid-catalog-icon"><Icon name={source.catalogUrl.includes('.pdf') ? 'description' : 'open_in_new'} size={25} /></span>
    </button>;
  }

  return <Screen header={<AppHeader title="SruSkid" leadingIcon="shopping_bag" onBack={() => navigate('/apps')} trailing={<span className="skid-city"><Icon name="location_on" size={16} />{t('skidCity')}</span>} />}>
    <div className="skid-page">
      {tab === 'offers' ? <section className="skid-intro">
        <div><p className="skid-eyebrow">{t('skidEyebrow')}</p><h2>{t('skidTitle')}</h2><p className="skid-intro-text">{t('skidIntro')}</p></div>
        <span className="skid-hero-symbol" aria-hidden="true">%</span>
      </section> : null}
      <nav className="skid-tabs" aria-label="SruSkid">
        {([['offers', 'skidDeals', active.length], ['favorites', 'skidFavorites', favorites.length], ['list', 'skidList', saved.items.filter(item => !item.checked).length]] as const).map(([value, key, count]) =>
          <button type="button" key={value} aria-current={tab === value ? 'page' : undefined} onClick={() => setTab(value)} className={tab === value ? 'is-active' : ''}>{t(key)}<span>{count}</span></button>)}
      </nav>

      <details className="skid-catalog-section"><summary><Icon name="description" size={20} />{t('skidCatalogs')}<Icon name="expand_more" size={20} /></summary><div className="skid-catalog-grid">{data?.stores.map(source => catalogCard(source))}</div></details>

      {tab !== 'list' ? <>
        <div className="skid-store-filters" aria-label={t('skidCatalogs')}>
          <button type="button" aria-pressed={store === 'all'} onClick={() => setStore('all')}>{t('skidAll')}</button>
          {data?.stores.map(source => <button type="button" key={source.id} aria-pressed={store === source.id} onClick={() => setStore(source.id)}>{source.name}{source.id === 'small' ? <span>PDF</span> : null}</button>)}
        </div>
        <div className="skid-search"><Icon name="search" size={23} /><input type="search" value={query} onChange={event => setQuery(event.target.value.slice(0, 150))} placeholder={t('skidSearch')} aria-label={t('skidSearch')} />{query ? <button type="button" onClick={() => setQuery('')} aria-label={t('skidClearSearch')}><Icon name="close" size={20} /></button> : null}</div>
        <details className="skid-filter-panel"><summary><Icon name="search" size={20} />{t('skidFilters')}{kind !== 'all' || maxPrice ? <span>•</span> : null}<Icon name="expand_more" size={20} /></summary><div className="skid-kind-filters">
          {([['all', 'skidAll'], ['discount', 'skidDiscounts'], ['bonus', 'skidBonuses'], ['promotion', 'skidPromos']] as const).map(([value, key]) => <button type="button" key={value} aria-pressed={kind === value} onClick={() => setKind(value)}>{t(key)}</button>)}
        </div>
        <div className="skid-sort-row">
          <label><span className="sr-only">{t('skidSort')}</span><select value={sort} onChange={event => setSort(event.target.value as Sort)}><option value="discount">{t('skidSortDiscount')}</option><option value="price">{t('skidSortPrice')}</option><option value="ending">{t('skidSortEnding')}</option></select></label>
          <label><span className="sr-only">{t('skidMaxPrice')}</span><input type="number" inputMode="decimal" min="0" max="100000000" step="1" value={maxPrice} onChange={event => setMaxPrice(event.target.value)} placeholder={t('skidMaxPrice')} /></label>
        </div>
        </details>
        {catalog.isPending ? <div className="skid-grid" role="status" aria-label={t('skidLoading')}>{[0, 1, 2, 3].map(i => <Skeleton key={i} className="h-72 rounded-[18px]" />)}</div>
          : catalog.isError && !data ? <EmptyState icon="cloud_off" title={t('skidLoadFailed')} action={<button type="button" className="skid-link-button" onClick={() => void catalog.refetch()}>{t('skidRetry')}</button>} />
            : <>
              {store === 'small' && tab === 'offers' && data?.stores.find(source => source.id === 'small') ? catalogCard(data.stores.find(source => source.id === 'small')!, true) : null}
              {store !== 'all' && data?.stores.find(source => source.id === store && (source.status === 'unavailable' || staleStore(source, now))) ? <p className="skid-notice"><Icon name="info" size={18} />{t(data.stores.find(source => source.id === store)?.status === 'unavailable' ? 'skidRefreshFailed' : 'skidStale')}</p> : null}
              <div className="skid-results"><span aria-live="polite">{t('skidResults')}: <strong>{filtered.length}</strong></span><button type="button" aria-label={t('skidRefresh')} disabled={catalog.isFetching} onClick={() => void catalog.refetch()}><Icon name="refresh" size={20} /></button></div>
              {filtered.length ? <div className="skid-grid">{filtered.map(item => {
                const source = data?.stores.find(row => row.id === item.store);
                const isFavorite = saved.favorites.includes(item.id);
                const onList = saved.items.some(row => row.id === item.id);
                const percent = discount(item);
                return <article key={item.id} className={`skid-offer skid-offer-${item.kind}`}>
                  <div className="skid-image-wrap">
                    <button type="button" className="skid-image-button" onClick={() => setSelected(item.id)} aria-label={item.title}><Photo offer={item} /></button>
                    {percent > 0 ? <span className="skid-badge">-{percent}%</span> : <span className={`skid-badge ${item.kind === 'bonus' ? 'is-bonus' : 'is-promo'}`}>{t(item.kind === 'bonus' ? 'skidBonuses' : 'skidPromos')}</span>}
                    <button type="button" className="skid-favorite" aria-label={t(isFavorite ? 'skidFavoriteRemove' : 'skidFavoriteAdd') + ': ' + item.title} aria-pressed={isFavorite} onClick={() => favorite(item.id)}><Icon name="favorite" size={21} filled={isFavorite} /></button>
                  </div>
                  <div className="skid-offer-body">
                    <div className="skid-store-name"><span>{source?.name}</span>{source?.channel === 'online' ? <small>{t('skidOnline')}</small> : null}</div>
                    <button type="button" className="skid-offer-title" onClick={() => setSelected(item.id)}>{item.title}</button>
                    {priceBlock(item)}
                    <span className="skid-until">{t('skidUntil')} {shortDate(item.endsAt)}</span>
                    {source?.updatedAt ? <span className="skid-until">{t('skidUpdated')}: {shortDate(source.updatedAt)}</span> : null}
                    <button type="button" className={`skid-add ${onList ? 'is-added' : ''}`} onClick={() => add(item)}><Icon name={onList ? 'check' : 'add'} size={18} />{t(onList ? 'skidAdded' : 'skidAdd')}</button>
                  </div>
                </article>;
              })}</div> : store === 'small' && tab === 'offers' ? null : <EmptyState icon={tab === 'favorites' && !saved.favorites.length ? 'favorite' : 'search'} title={t(tab === 'favorites' && !saved.favorites.length ? 'skidEmptyFavorites' : 'skidNoResults')} text={t(tab === 'favorites' && !saved.favorites.length ? 'skidEmptyFavoritesHint' : 'skidNoResultsHint')} action={saved.favorites.length || tab !== 'favorites' ? <button type="button" className="skid-link-button" onClick={reset}>{t('skidReset')}</button> : undefined} />}
            </>}
      </> : <>
        <form className="skid-manual" onSubmit={ownItem}><label className="sr-only" htmlFor="skid-manual">{t('skidManual')}</label><input id="skid-manual" value={manual} maxLength={300} placeholder={t('skidManualPlaceholder')} onChange={event => setManual(event.target.value)} /><button type="submit" disabled={!manual.trim()} aria-label={t('skidManualAdd')}><Icon name="add" size={23} /></button></form>
        {!saved.items.length ? <EmptyState icon="shopping_bag" title={t('skidEmptyList')} text={t('skidEmptyListHint')} /> : <>
          <div className="skid-shopping-list">{saved.items.map(item => {
            const current = active.find(row => row.id === item.id);
            return <div className={`skid-list-item ${item.checked ? 'is-checked' : ''}`} key={item.id}>
              <button type="button" role="checkbox" aria-checked={item.checked} aria-label={t('skidMark') + ': ' + item.title} className="skid-check" onClick={() => setSaved(s => ({ ...s, items: s.items.map(row => row.id === item.id ? { ...row, checked: !row.checked } : row) }))}><Icon name={item.checked ? 'check_circle' : 'radio_button_unchecked'} size={24} /></button>
              <div className="skid-list-item-copy"><strong>{item.title}</strong><span>{item.store ? data?.stores.find(source => source.id === item.store)?.name : t('skidManual')}{current?.price ? ' · ' + currency(current.price * item.quantity) : ' · ' + t(item.store && !current ? 'skidExpired' : 'skidUnknown')}</span>
                <div className="skid-quantity"><button type="button" aria-label={t('skidLess') + ': ' + item.title} disabled={item.quantity <= 1} onClick={() => setSaved(s => ({ ...s, items: s.items.map(row => row.id === item.id ? { ...row, quantity: row.quantity - 1 } : row) }))}>-</button><span>{item.quantity}</span><button type="button" aria-label={t('skidMore') + ': ' + item.title} disabled={item.quantity >= 99} onClick={() => setSaved(s => ({ ...s, items: s.items.map(row => row.id === item.id ? { ...row, quantity: row.quantity + 1 } : row) }))}>+</button></div>
              </div><button type="button" className="skid-remove" aria-label={t('skidRemove') + ': ' + item.title} onClick={() => setSaved(s => ({ ...s, items: s.items.filter(row => row.id !== item.id) }))}><Icon name="close" size={20} /></button>
            </div>;
          })}</div>
          <div className="skid-total"><div><span>{t('skidEstimate')}</span><strong>{currency(totals.total)}</strong></div><p>{t('skidEstimateHint')}</p>{totals.unknown > 0 ? <p>{t('skidUnknown')}: {totals.unknown}</p> : null}</div>
          <div className="skid-list-actions"><button type="button" onClick={() => void copyList()}><Icon name="content_copy" size={18} />{t('skidCopy')}</button>{completed > 0 ? <button type="button" onClick={() => setSaved(s => ({ ...s, items: s.items.filter(item => !item.checked) }))}>{t('skidClearCompleted')} ({completed})</button> : null}</div>
        </>}
      </>}

      <a className="skid-arzan" href="https://arzan.kz/ru/almaty" target="_blank" rel="noopener noreferrer" onClick={event => { event.preventDefault(); openLink('https://arzan.kz/ru/almaty'); }}><span className="skid-arzan-icon"><Icon name="compare_arrows" size={25} /></span><span><strong>{t('skidArzanTitle')}</strong><span>{t('skidArzanText')}</span></span><Icon name="open_in_new" size={20} /></a>
      <footer className="skid-footer"><p>{t('skidDisclaimer')}</p><p>{t('skidDevice')}</p><p>{t('skidOnlyActive')}</p></footer>
    </div>

    <dialog ref={dialog} className="skid-dialog" onCancel={() => setSelected(null)} onClose={() => setSelected(null)} onClick={event => { if (event.target === event.currentTarget) setSelected(null); }} aria-labelledby="skid-detail-title">
      {offer && offerStore ? <div className="skid-detail"><button type="button" className="skid-detail-close" autoFocus aria-label={t('skidClose')} onClick={() => setSelected(null)}><Icon name="close" size={23} /></button><div className="skid-detail-photo"><Photo key={offer.id} offer={offer} /></div>
        <p className="skid-detail-store">{offerStore.name} · {t('skidCity')} · {t(offerStore.channel === 'online' ? 'skidOnline' : 'skidStorePrice')}</p><h2 id="skid-detail-title">{offer.title}</h2>{priceBlock(offer, true)}
        <p className="skid-until">{t('skidUntil')} {shortDate(offer.endsAt)}</p>{offer.condition ? <section className="skid-terms"><h3>{t('skidConditions')}</h3><p>{offer.condition}</p></section> : null}
        {offerStore.updatedAt ? <p className="skid-checked-at">{t('skidUpdated')}: {shortDate(offerStore.updatedAt)} · {new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Almaty' }).format(new Date(offerStore.updatedAt))}</p> : null}
        {staleStore(offerStore, now) || offerStore.status === 'unavailable' ? <p className="skid-notice">{t('skidStale')}</p> : null}
        {!activeOffer(offer, now) ? <p className="skid-notice">{t('skidExpired')}</p> : <button type="button" className="skid-add" onClick={() => add(offer)}><Icon name="add" size={20} />{t('skidAdd')}</button>}
        <button type="button" className="skid-source" onClick={() => openLink(offer.sourceUrl)}>{t('skidOpenSource')}<Icon name="open_in_new" size={18} /></button>
      </div> : null}
    </dialog>
  </Screen>;
}
