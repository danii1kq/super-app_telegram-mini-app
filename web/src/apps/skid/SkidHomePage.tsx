import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useSession } from '@/app/session';
import { useI18n, useT } from '@/shared/i18n';
import { AppHeader, EmptyState, Icon, Screen, Skeleton } from '@/shared/ui';
import { useToast } from '@/shared/ui/toast';
import { copyText, deviceStorage, haptic, openLink, requestBotWriteAccess } from '@/shared/telegram/sdk';
import { api } from '@/shared/api/client';
import { useNow } from '@/shared/useNow';
import { useDeviceKeys } from '@/shared/telegram/useDeviceKeys';
import { useSetSkidSubscription, useSkidCatalog, useSkidSubscriptions } from './api';
import { activeOffer, archivedOffer, discount, filterOffers, listTotal, matchesSource, mergeBundle, parseSaved, parseSourceFilter, SECTIONS, staleStore, type Offer, type Saved, type Sort, type SourceFilter, type Store } from './model';
import './skid.css';
import { BasketComparison, BudgetBuilder, PriceTools, WatchedProducts } from './PriceTools';

const OFFERS_PER_PAGE = 48;

function Photo({ offer }: { offer: Offer }) {
  const t = useT();
  const [failed, setFailed] = useState(false);
  return offer.image && !failed ? <img src={offer.image} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
    : <span className="skid-photo-fallback"><Icon name="shopping_bag" size={34} /><span>{t('skidNoPhoto')}</span></span>;
}

function documentPromo(offer: Offer) { return offer.kind === 'promotion' && /\.pdf(?:[#?]|$)/i.test(offer.sourceUrl); }

export function SkidHomePage() {
  const { me } = useSession();
  return <SkidScreen key={me?.id ?? 'preview'} storageKey={`srunal.skid.v1.${me?.id ?? 'preview'}`} />;
}

function SkidScreen({ storageKey }: { storageKey: string }) {
  useDeviceKeys(storageKey);
  const { me } = useSession();
  const t = useT();
  const { lang } = useI18n();
  const navigate = useNavigate();
  const { show } = useToast();
  const catalog = useSkidCatalog();
  const subscriptions = useSkidSubscriptions(me?.id);
  const setSubscription = useSetSkidSubscription(me?.id);
  const [params, setParams] = useSearchParams();
  const source = parseSourceFilter(params.get('source'));
  const section = SECTIONS.some(row => row.id === params.get('section')) ? params.get('section')! : 'all';
  const currentSection = SECTIONS.find(row => row.id === section);
  const followed = subscriptions.data?.sections.includes(section) ?? false;
  const [permitting, setPermitting] = useState(false);
  const [archive, setArchive] = useState(false);
  const now = useNow(30_000);
  const [saved, setSaved] = useState<Saved>(() => parseSaved(deviceStorage.get(storageKey)));
  const [tab, setTab] = useState<'offers' | 'favorites' | 'list'>('offers');
  const [store, setStore] = useState('all');
  const [kind, setKind] = useState('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('discount');
  const [maxPrice, setMaxPrice] = useState('');
  const [page, setPage] = useState({ filter: '', limit: OFFERS_PER_PAGE });
  const [manual, setManual] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const openedOffer = useRef('');
  const locale = lang === 'ru' ? 'ru-RU' : lang === 'kk' ? 'kk-KZ' : 'en-GB';
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }), [locale]);
  const date = useMemo(() => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'Asia/Almaty' }), [locale]);
  const currency = (minor: number) => number.format(minor / 100) + ' ₸';
  const shortDate = (day: string) => date.format(new Date(day.length === 10 ? day + 'T12:00:00Z' : day));
  const filter = JSON.stringify([tab, store, kind, query, sort, section, archive, source, maxPrice]);
  const visible = page.filter === filter ? page.limit : OFFERS_PER_PAGE;

  useEffect(() => { deviceStorage.set(storageKey, JSON.stringify(saved)); }, [saved, storageKey]);
  useEffect(() => {
    if (selected && dialog.current && !dialog.current.open) dialog.current.showModal();
    if (!selected && dialog.current?.open) dialog.current.close();
  }, [selected]);

  const data = catalog.data;
  const active = useMemo(() => data?.offers.filter(offer => activeOffer(offer, now)) ?? [], [data, now]);
  const sourceActive = active.filter(offer => matchesSource(offer, source));
  const sourceStores = data?.stores.filter(store => data.offers.some(offer => offer.store === store.id && matchesSource(offer, source)));
  const favorites = sourceActive.filter(offer => saved.favorites.includes(offer.id));
  const filtered = useMemo(() => filterOffers((data?.offers ?? []).filter(offer => tab !== 'favorites' || saved.favorites.includes(offer.id)),
    { store, kind, query, sort, section, archive, source, maxPrice: maxPrice.trim() ? Math.round(Number(maxPrice) * 100) : null }, now), [data, saved.favorites, tab, store, kind, query, sort, section, archive, source, maxPrice, now]);
  const offer = data?.offers.find(row => row.id === selected);
  const offerStore = data?.stores.find(row => row.id === offer?.store);
  const totals = listTotal(saved.items, data?.offers ?? [], now);
  const completed = saved.items.filter(item => item.checked).length;
  useEffect(() => {
    const id = params.get('offer');
    if (id && id !== openedOffer.current && data?.offers.some(row => row.id === id)) { openedOffer.current = id; setSelected(id); }
  }, [params, data]);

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
  function addBundle(offers: Offer[]) {
    const items = mergeBundle(saved.items, offers);
    if (!items) { show(t('skidBundleLimit'), 'error'); return; }
    setSaved(current => ({ ...current, items })); setTab('list'); haptic.tap(); show(t('skidAddedToast'));
  }
  function chooseSection(id: string) { setParams(current => { const next = new URLSearchParams(current); if (id === 'all') next.delete('section'); else next.set('section', id); return next; }, { replace: true }); }
  function chooseSource(value: SourceFilter) {
    setParams(current => { const next = new URLSearchParams(current); if (value === 'official') next.delete('source'); else next.set('source', value); return next; }, { replace: true });
    setStore('all');
  }
  function reset() { setStore('all'); setKind('all'); setQuery(''); setMaxPrice(''); setArchive(false); chooseSection('all'); }
  async function toggleSubscription() {
    if (!me || !currentSection || !subscriptions.data) return;
    try {
      setPermitting(true);
      if (!followed && !subscriptions.data.bot_opt_in) {
        if (!await requestBotWriteAccess()) { show(t('skidTelegramOnly'), 'error'); return; }
        await api('/split/bot-access', { method: 'POST', body: { opt_in: true } });
      }
      const enabled = !followed;
      await setSubscription.mutateAsync({ section, enabled });
      haptic.tap(); show(t(enabled ? 'skidFollowedToast' : 'skidUnfollowedToast'));
    } catch { show(t('retryConnection'), 'error'); }
    finally { setPermitting(false); }
  }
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
      {item.kind === 'bonus' ? <><strong>+{number.format((item.bonus ?? 0) / 100)} {t('skidPoints')}</strong><span>{t('skidBonusLabel')}</span></>
        : item.price !== null ? <><strong>{item.priceFrom ? t('skidPriceFrom') + ' ' : ''}{currency(item.price)}</strong>{item.oldPrice ? <del>{currency(item.oldPrice)}</del> : <span>{t('skidPromotion')}</span>}</>
          : null}
      {item.unitPrice && item.price !== null ? <span className="skid-unit-price">{currency(item.unitPrice.price)} / {t(item.unitPrice.unit === 'kg' ? 'skidKg' : 'skidL')}</span> : null}
    </div>;
  }
  function catalogCard(source: Store) {
    return <button type="button" key={source.id} className="skid-catalog" onClick={() => { reset(); setTab('offers'); setStore(source.id); }}>
      <div className="skid-catalog-copy"><strong>{source.name}</strong><span>{t('skidCatalog')}</span></div>
      <span className="skid-catalog-icon"><Icon name="shopping_bag" size={25} /></span>
    </button>;
  }

  return <Screen header={<AppHeader title="SruSkid" leadingIcon="shopping_bag" onBack={() => navigate('/apps')} trailing={<span className="skid-city"><Icon name="location_on" size={16} />{t('skidCity')}</span>} />}>
    <div className="skid-page">
      {tab === 'offers' ? <section className="skid-intro">
        <div><p className="skid-eyebrow">{t('skidEyebrow')}</p><h2>{t('skidTitle')}</h2><p className="skid-intro-text">{t('skidIntro')}</p></div>
        <span className="skid-hero-symbol" aria-hidden="true">%</span>
      </section> : null}
      <nav className="skid-tabs" aria-label="SruSkid">
        {([['offers', 'skidDeals', sourceActive.length], ['favorites', 'skidFavorites', favorites.length], ['list', 'skidList', saved.items.filter(item => !item.checked).length]] as const).map(([value, key, count]) =>
          <button type="button" key={value} aria-current={tab === value ? 'page' : undefined} onClick={() => setTab(value)} className={tab === value ? 'is-active' : ''}>{t(key)}<span>{count}</span></button>)}
      </nav>

      {tab !== 'list' ? <div className="skid-tabs" role="group" aria-label={t('skidSources')}>
        {([['all', 'skidAll'], ['official', 'skidOurSources'], ['arzan', 'skidArzan']] as const).map(([value, key]) => <button type="button" key={value} data-source={value} aria-pressed={source === value} className={source === value ? 'is-active' : ''} onClick={() => chooseSource(value)}>{t(key)}</button>)}
      </div> : null}

      <details className="skid-catalog-section"><summary><Icon name="description" size={20} />{t('skidCatalogs')}<Icon name="expand_more" size={20} /></summary><div className="skid-catalog-grid">{sourceStores?.map(store => catalogCard(store))}</div></details>

      {tab !== 'list' ? <>
        <div className="skid-store-filters" aria-label={t('skidCatalogs')}>
          <button type="button" aria-pressed={store === 'all'} onClick={() => setStore('all')}>{t('skidAll')}</button>
          {sourceStores?.map(row => <button type="button" key={row.id} aria-pressed={store === row.id} onClick={() => setStore(row.id)}>{row.name}</button>)}
        </div>
        <nav className="skid-section-filters" aria-label={t('skidSections')}>
          <button type="button" aria-pressed={section === 'all'} onClick={() => chooseSection('all')}>{t('skidAllSections')}</button>
          {SECTIONS.map(row => <button type="button" key={row.id} aria-pressed={section === row.id} onClick={() => chooseSection(row.id)}>{row.labels[lang]}{subscriptions.data?.sections.includes(row.id) ? <Icon name="check" size={14} /> : null}</button>)}
        </nav>
        <section className="skid-subscribe" aria-label={t('skidSubscriptions')}>
          <Icon name="notifications" size={23} />
          <div><strong>{currentSection ? currentSection.labels[lang] : t('skidSubscriptions')}</strong><p>{!currentSection ? t('skidChooseSection') : !me || followed && !subscriptions.data?.bot_opt_in ? t('skidTelegramOnly') : followed ? t('skidFollowingHint') : t('skidFollowHint')}</p></div>
          {currentSection && me ? <button type="button" disabled={permitting || setSubscription.isPending || !subscriptions.data} onClick={() => void toggleSubscription()}>{permitting ? t('skidSaving') : followed ? t('skidUnfollow') : subscriptions.data && !subscriptions.data.bot_opt_in ? t('skidAllowFollow') : t('skidFollow')}</button> : null}
          {subscriptions.isError ? <button type="button" onClick={() => void subscriptions.refetch()}>{t('skidRetry')}</button> : null}
        </section>
        {data && tab === 'offers' ? <><BudgetBuilder catalog={data} source={source} money={currency} onAdd={addBundle} /><WatchedProducts userId={me?.id} money={currency} onOpen={id => { if (data.offers.some(row => row.id === id)) setSelected(id); else show(t('skidExpired'), 'error'); }} /></> : null}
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
              {store !== 'all' && data?.stores.find(source => source.id === store && (source.status === 'unavailable' || staleStore(source, now))) ? <p className="skid-notice"><Icon name="info" size={18} />{t(data.stores.find(source => source.id === store)?.status === 'unavailable' ? 'skidRefreshFailed' : 'skidStale')}</p> : null}
              <div className="skid-results"><span aria-live="polite">{t('skidResults')}: <strong>{filtered.length}</strong></span><div className="skid-results-actions"><button type="button" className="skid-archive-toggle" aria-pressed={archive} onClick={() => setArchive(!archive)}>{t(archive ? 'skidCurrent' : 'skidArchive')}</button><button type="button" aria-label={t('skidRefresh')} disabled={catalog.isFetching} onClick={() => void catalog.refetch()}><Icon name="refresh" size={20} /></button></div></div>
              {archive ? <p className="skid-notice"><Icon name="info" size={18} />{t('skidArchiveHint')}</p> : null}
              {filtered.length ? <div className="skid-grid">{filtered.slice(0, visible).map(item => {
                const source = data?.stores.find(row => row.id === item.store);
                const isFavorite = saved.favorites.includes(item.id);
                const onList = saved.items.some(row => row.id === item.id);
                const percent = discount(item);
                return <article key={item.id} className={`skid-offer skid-offer-${item.kind}`}>
                  <div className={`skid-image-wrap ${documentPromo(item) ? 'is-document-promo' : ''}`}>
                    <button type="button" className="skid-image-button" onClick={() => setSelected(item.id)} aria-label={item.title}>{documentPromo(item) ? <Icon name="description" size={25} /> : <Photo offer={item} />}</button>
                    {percent > 0 ? <span className="skid-badge">-{percent}%</span> : <span className={`skid-badge ${item.kind === 'bonus' ? 'is-bonus' : 'is-promo'}`}>{t(item.kind === 'bonus' ? 'skidBonuses' : 'skidPromos')}</span>}
                    <button type="button" className="skid-favorite" aria-label={t(isFavorite ? 'skidFavoriteRemove' : 'skidFavoriteAdd') + ': ' + item.title} aria-pressed={isFavorite} onClick={() => favorite(item.id)}><Icon name="favorite" size={21} filled={isFavorite} /></button>
                  </div>
                  <div className="skid-offer-body">
                    <div className="skid-store-name"><span>{source?.name}</span>{(item.channel ?? source?.channel) === 'online' ? <small>{t('skidOnline')}</small> : null}{item.source === 'arzan' ? <small>{t('skidViaArzan')}</small> : null}</div>
                    <button type="button" className="skid-offer-title" onClick={() => setSelected(item.id)}>{item.title}</button>
                    {item.kind === 'promotion' && item.condition ? <p className="skid-card-terms">{item.condition}</p> : null}
                    {priceBlock(item)}
                    {archivedOffer(item, now) ? <span className="skid-archive-label">{t('skidArchive')}</span> : null}
                    {item.verifiedAt || source?.updatedAt ? <span className="skid-until">{t('skidUpdated')}: {shortDate((item.verifiedAt ?? source!.updatedAt)!)}</span> : null}
                    {item.kind === 'promotion' && item.price === null ? <button type="button" className="skid-add" onClick={() => setSelected(item.id)}>{t('skidDetails')}</button> : <button type="button" disabled={archive} className={`skid-add ${onList ? 'is-added' : ''}`} onClick={() => add(item)}><Icon name={onList ? 'check' : 'add'} size={18} />{t(onList ? 'skidAdded' : 'skidAdd')}</button>}
                  </div>
                </article>;
              })}</div> : <EmptyState icon={tab === 'favorites' && !saved.favorites.length ? 'favorite' : 'search'} title={t(tab === 'favorites' && !saved.favorites.length ? 'skidEmptyFavorites' : 'skidNoResults')} text={t(tab === 'favorites' && !saved.favorites.length ? 'skidEmptyFavoritesHint' : 'skidNoResultsHint')} action={saved.favorites.length || tab !== 'favorites' ? <button type="button" className="skid-link-button" onClick={reset}>{t('skidReset')}</button> : undefined} />}
              {filtered.length > visible ? <button type="button" className="skid-link-button skid-load-more" onClick={() => setPage({ filter, limit: visible + OFFERS_PER_PAGE })}>{t('loadMore')}</button> : null}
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
          {data ? <BasketComparison items={saved.items} catalog={data} money={currency} /> : null}
          <div className="skid-list-actions"><button type="button" onClick={() => void copyList()}><Icon name="content_copy" size={18} />{t('skidCopy')}</button>{completed > 0 ? <button type="button" onClick={() => setSaved(s => ({ ...s, items: s.items.filter(item => !item.checked) }))}>{t('skidClearCompleted')} ({completed})</button> : null}</div>
        </>}
      </>}

      <footer className="skid-footer"><p>{t('skidDisclaimer')}</p><p>{t('skidDevice')}</p><p>{t('skidOnlyActive')}</p></footer>
    </div>

    <dialog ref={dialog} className="skid-dialog" onCancel={() => setSelected(null)} onClose={() => setSelected(null)} onClick={event => { if (event.target === event.currentTarget) setSelected(null); }} aria-labelledby="skid-detail-title">
      {offer && offerStore ? <div className={`skid-detail ${documentPromo(offer) ? 'is-document-promo' : ''}`}><button type="button" className="skid-detail-close" autoFocus aria-label={t('skidClose')} onClick={() => setSelected(null)}><Icon name="close" size={23} /></button>{documentPromo(offer) ? null : <div className="skid-detail-photo"><Photo key={offer.id} offer={offer} /></div>}
        <p className="skid-detail-store">{offerStore.name} · {t('skidCity')} · {t((offer.channel ?? offerStore.channel) === 'online' ? 'skidOnline' : 'skidStorePrice')}{offer.source === 'arzan' ? ' · ' + t('skidViaArzan') : ''}</p><h2 id="skid-detail-title">{offer.title}</h2>{priceBlock(offer, true)}
        {offer.condition ? <section className="skid-terms"><h3>{t('skidConditions')}</h3><p>{offer.condition}</p></section> : null}
        {offer.verifiedAt || offerStore.updatedAt ? <p className="skid-checked-at">{t('skidUpdated')}: {shortDate((offer.verifiedAt ?? offerStore.updatedAt)!)} · {new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Almaty' }).format(new Date((offer.verifiedAt ?? offerStore.updatedAt)!))}</p> : null}
        {staleStore({ ...offerStore, updatedAt: offer.verifiedAt ?? offerStore.updatedAt }, now) ? <p className="skid-notice">{t('skidStale')}</p> : null}
        {!activeOffer(offer, now) ? <p className="skid-notice">{t('skidExpired')}</p> : offer.kind === 'promotion' && offer.price === null ? null : <button type="button" className="skid-add" onClick={() => add(offer)}><Icon name="add" size={20} />{t('skidAdd')}</button>}
        {offer.price !== null ? <PriceTools key={offer.id} offer={offer} userId={me?.id} money={currency} store={offerStore} /> : null}
        <button type="button" className="skid-source" onClick={() => openLink(offer.sourceUrl)}>{t(offer.source === 'arzan' ? 'skidArzanSource' : 'skidOpenSource')}<Icon name="open_in_new" size={18} /></button>
      </div> : null}
    </dialog>
  </Screen>;
}
