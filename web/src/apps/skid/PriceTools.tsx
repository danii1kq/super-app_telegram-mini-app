import { useEffect, useMemo, useState } from 'react';
import { api } from '@/shared/api/client';
import { useI18n, useT } from '@/shared/i18n';
import { haptic, isMiniApp, requestBotWriteAccess } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { useToast } from '@/shared/ui/toast';
import { useNow } from '@/shared/useNow';
import { usePriceHistory, usePriceWatches, useSetPriceWatch } from './api';
import { activeOffer, buildBundle, compareBasket, inputMoney, staleStore, type BundleKind, type Catalog, type ListItem, type Offer, type SourceFilter, type Store } from './model';

type Money = (minor: number) => string;

export function BudgetBuilder({ catalog, source, money, onAdd }: { catalog: Catalog; source: SourceFilter; money: Money; onAdd: (offers: Offer[]) => void }) {
  const t = useT();
  const now = useNow(30_000);
  const [kind, setKind] = useState<BundleKind>('cinema');
  const [budget, setBudget] = useState('3000');
  const bundle = useMemo(() => buildBundle(catalog.offers, kind, inputMoney(budget) ?? 0, source, now), [catalog, kind, budget, source, now]);
  return <details className="skid-tool"><summary><Icon name="shopping_bag" size={21} />{t('skidBudgetTitle')}<Icon name="expand_more" size={20} /></summary>
    <div className="skid-tool-content"><div className="skid-tool-fields">
      <label>{t('skidBundleKind')}<select value={kind} onChange={e => setKind(e.target.value as BundleKind)}><option value="cinema">{t('skidCinema')}</option><option value="tea">{t('skidTea')}</option><option value="breakfast">{t('skidBreakfast')}</option><option value="basics">{t('skidBasics')}</option></select></label>
      <label>{t('skidBudgetLimit')}<input type="number" inputMode="decimal" min="0.01" step="0.01" max="99999999.99" value={budget} onChange={e => setBudget(e.target.value)} /></label>
    </div>
    {bundle ? <><ul className="skid-tool-list">{bundle.offers.map(offer => <li key={offer.id}><span>{offer.title}<small>{catalog.stores.find(store => store.id === offer.store)?.name}</small></span><strong>{money(offer.price!)}</strong></li>)}</ul><p className="skid-tool-total">{t('skidEstimate')}: <strong>{money(bundle.total)}</strong></p><button type="button" className="skid-add" onClick={() => onAdd(bundle.offers)}>{t('skidAddBundle')}</button></> : <p className="skid-tool-hint" role="status">{t('skidNoBundle')}</p>}
    <p className="skid-tool-hint">{t('skidBundleHint')}</p></div>
  </details>;
}

export function BasketComparison({ items, catalog, money }: { items: ListItem[]; catalog: Catalog; money: Money }) {
  const t = useT();
  const now = useNow(30_000);
  const comparison = useMemo(() => compareBasket(items, catalog, now), [items, catalog, now]);
  if (!items.some(item => !item.checked)) return null;
  return <details className="skid-tool" open><summary><Icon name="compare_arrows" size={21} />{t('skidCompareBasket')}<Icon name="expand_more" size={20} /></summary><div className="skid-tool-content">
    {comparison.rows.length ? <ul className="skid-tool-list">{comparison.rows.map((row, i) => <li key={row.store.id} className={i === 0 && row.complete ? 'is-best' : ''}><span>{row.store.name}<small>{t('skidMatched')}: {row.matched}/{row.wanted} · {t(row.complete ? 'skidWholeBasket' : 'skidPartialBasket')}</small></span><strong>{money(row.total)}</strong></li>)}</ul> : <p className="skid-tool-hint">{t('skidCompareEmpty')}</p>}
    {comparison.saving > 0 ? <p className="skid-tool-total">{t('skidCanSave')}: <strong>{money(comparison.saving)}</strong></p> : null}<p className="skid-tool-hint">{t('skidCompareHint')}</p>
  </div></details>;
}

export function WatchedProducts({ userId, money, onOpen }: { userId?: string; money: Money; onOpen: (id: string) => void }) {
  const t = useT();
  const watches = usePriceWatches(userId);
  const save = useSetPriceWatch(userId);
  const { show } = useToast();
  if (!userId) return null;
  return <details className="skid-tool"><summary><Icon name="notifications" size={21} />{t('skidWatched')} ({watches.data?.watches.length ?? 0})<Icon name="expand_more" size={20} /></summary><div className="skid-tool-content">
    {watches.isError ? <button type="button" className="skid-link-button" onClick={() => void watches.refetch()}>{t('skidRetry')}</button> : !watches.data?.watches.length ? <p className="skid-tool-hint">{t('skidWatchEmpty')}</p> : <ul className="skid-tool-list">{watches.data.watches.map(watch => <li key={watch.offer_id}><button type="button" className="skid-watch-name" onClick={() => onOpen(watch.offer_id)}>{watch.title}<small>{t('skidTarget')}: {money(watch.target_price)} · {watch.available ? money(watch.price) : t('skidUnknown')}</small></button><button type="button" className="skid-remove" aria-label={t('skidStopWatch') + ': ' + watch.title} disabled={save.isPending} onClick={() => void save.mutateAsync({ id: watch.offer_id, target: null }).catch(() => show(t('retryConnection'), 'error'))}><Icon name="close" size={20} /></button></li>)}</ul>}
    {watches.data && !watches.data.bot_opt_in ? <p className="skid-tool-hint">{t('skidWatchMuted')}</p> : null}
  </div></details>;
}

export function PriceTools({ offer, userId, money, store }: { offer: Offer; userId?: string; money: Money; store?: Store }) {
  const t = useT();
  const { lang } = useI18n();
  const { show } = useToast();
  const now = useNow(30_000);
  const available = activeOffer(offer, now) && (!offer.verifiedAt || now - Date.parse(offer.verifiedAt) <= 48 * 3_600_000)
    && (!store || !staleStore({ ...store, updatedAt: offer.verifiedAt ?? store.updatedAt }, now));
  const history = usePriceHistory(offer.id, userId);
  const watches = usePriceWatches(userId);
  const save = useSetPriceWatch(userId);
  const watch = watches.data?.watches.find(row => row.offer_id === offer.id);
  const [target, setTarget] = useState(() => ((offer.price ?? 0) * 0.9 / 100).toFixed(2));
  const [dirty, setDirty] = useState(false);
  const [permitting, setPermitting] = useState(false);
  useEffect(() => { if (watch && !dirty) setTarget((watch.target_price / 100).toFixed(2)); }, [watch, dirty]);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const price = inputMoney(target);
    if (!available) { show(t('skidExpired'), 'error'); return; }
    if (price === null) { show(t('skidInvalidPrice'), 'error'); return; }
    try {
      setPermitting(true);
      if (!watches.data?.bot_opt_in && isMiniApp()) {
        if (!await requestBotWriteAccess()) { show(t('skidTelegramOnly'), 'error'); return; }
        await api('/split/bot-access', { method: 'POST', body: { opt_in: true } });
      }
      const saved = await save.mutateAsync({ id: offer.id, target: price });
      setDirty(false); haptic.tap(); show(t(saved.bot_opt_in ? 'skidWatchSaved' : 'skidWatchSavedMuted'));
    } catch (error) { show(error instanceof Error ? error.message : t('retryConnection'), 'error'); }
    finally { setPermitting(false); }
  }
  const points = history.data?.points ?? [];
  const minimum = Math.min(...points.map(point => point.price));
  const maximum = Math.max(...points.map(point => point.price));
  const first = Date.parse(points[0]?.at ?? '');
  const last = Date.parse(points.at(-1)?.at ?? '');
  const chart = points.map(point => ({ ...point, x: points.length === 1 ? 160 : 10 + 300 * (Date.parse(point.at) - first) / Math.max(1, last - first), y: minimum === maximum ? 60 : 110 - 100 * (point.price - minimum) / (maximum - minimum) }));
  const date = (at: string) => new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : lang === 'kk' ? 'kk-KZ' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Almaty' }).format(new Date(at));
  return <>
    <section className="skid-tool skid-price-history"><h3>{t('skidHistory')}</h3>
      {!userId ? <p className="skid-tool-hint">{t('skidLoginTools')}</p> : history.isPending ? <p className="skid-tool-hint" role="status">{t('skidLoading')}</p> : history.isError ? <button type="button" className="skid-link-button" onClick={() => void history.refetch()}>{t('skidRetry')}</button> : points.length ? <>
        <svg viewBox="0 0 320 120" preserveAspectRatio="none" className="skid-history-chart" role="img" aria-label={t('skidHistory')}><title>{t('skidHistory')}</title><polyline points={chart.map(point => `${point.x},${point.y}`).join(' ')} />{chart.map(point => <circle key={point.at} cx={point.x} cy={point.y} r="3"><title>{date(point.at)}: {money(point.price)}</title></circle>)}</svg>
        {history.data?.minimum != null ? <p className="skid-tool-total">{t('skidHistoryMinimum')}: <strong>{money(history.data.minimum)}</strong></p> : null}
        <details><summary className="skid-history-records">{t('skidHistoryRecords')} ({points.length})</summary><ul className="skid-tool-list skid-history-points">{points.map(point => <li key={point.at}><time dateTime={point.at}>{date(point.at)}</time><strong>{money(point.price)}</strong></li>)}</ul></details>
      </> : <p className="skid-tool-hint">{t('skidHistoryEmpty')}</p>}
      <p className="skid-tool-hint">{t('skidHistoryHint')}</p>
    </section>
    {offer.price !== null && userId ? <section className="skid-tool"><h3>{t('skidWatchPrice')}</h3><form className="skid-tool-content" onSubmit={e => void submit(e)}><label className="skid-price-target">{t('skidTarget')}<input type="number" inputMode="decimal" min="0.01" max="99999999.99" step="0.01" value={target} onChange={e => { setDirty(true); setTarget(e.target.value); }} /></label><p className="skid-tool-hint">{t('skidWatchHint')}</p><button type="submit" className="skid-add" disabled={permitting || save.isPending || !watches.data || !available}>{t(watch ? 'skidUpdateWatch' : 'skidWatchPrice')}</button>{watch ? <button type="button" className="skid-link-button" disabled={save.isPending} onClick={() => void save.mutateAsync({ id: offer.id, target: null }).catch(() => show(t('retryConnection'), 'error'))}>{t('skidStopWatch')}</button> : null}{watches.data && !watches.data.bot_opt_in ? <p className="skid-tool-hint">{t('skidWatchMuted')}</p> : null}{watches.isError ? <button type="button" className="skid-link-button" onClick={() => void watches.refetch()}>{t('skidRetry')}</button> : null}</form></section> : null}
  </>;
}
