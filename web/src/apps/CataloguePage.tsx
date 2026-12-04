import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { APPS, type AppId } from '@/app/registry';
import { useSession } from '@/app/session';
import { useZenAccess } from '@/app/zenAccess';
import { SupportBlock } from './SupportBlock';
import { AppHeader, Card, FieldError, Icon, PrimaryButton, Screen, SecondaryButton } from '@/shared/ui';
import { useI18n } from '@/shared/i18n';
import './catalogue.css';

const CARD_MOTIFS: Record<AppId, string> = {
  game: 'auto_awesome',
  tinder: 'favorite',
  doc: 'edit_note',
  work: 'handshake',
  split: 'groups',
  pulse: 'schedule',
  skid: 'percent',
  art: 'edit',
  zen: 'chat_bubble',
};

const pinLabels = {
  ru: { edit: 'Настроить', title: 'Закреплённые приложения', up: 'Выше', down: 'Ниже', reset: 'Сбросить порядок' },
  kk: { edit: 'Баптау', title: 'Бекітілген қолданбалар', up: 'Жоғары', down: 'Төмен', reset: 'Ретті қалпына келтіру' },
  en: { edit: 'Customize', title: 'Pinned apps', up: 'Move up', down: 'Move down', reset: 'Reset order' },
};
const moveClass = 'grid size-11 shrink-0 place-items-center rounded-xl text-accent disabled:opacity-30 focus-visible:ring-2 focus-visible:ring-accent';

function orderedApps(pinned: AppId[], canUseZen: boolean) {
  const visible = APPS.filter(app => app.id !== 'zen' || canUseZen);
  const first = pinned.flatMap(id => visible.filter(app => app.id === id));
  return [...first, ...visible.filter(app => !pinned.includes(app.id))];
}

export function CataloguePage() {
  const { me } = useSession();
  return <Catalogue key={me?.id} />;
}

function Catalogue() {
  const { lang, t } = useI18n();
  const { me, savePinnedApps } = useSession();
  const { allowed: canUseZen, pending: checkingApps } = useZenAccess();
  const copy = pinLabels[lang];
  const [draftPins, setDraft] = useState<AppId[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const visiblePin = (id: AppId) => id !== 'zen' || canUseZen;
  const pinned = (me?.pinned_apps ?? []).filter(visiblePin);
  const draft = draftPins?.filter(visiblePin) ?? null;
  const cards = orderedApps(pinned, canUseZen);

  const close = () => {
    if (saving.current) return;
    setDraft(null);
    setFailed(false);
    editButton.current?.focus({ preventScroll: true });
  };
  const move = (index: number, by: number) => {
    if (!draft || saving.current) return;
    const next = [...draft];
    const id = next[index];
    const neighbor = next[index + by];
    if (!id || !neighbor) return;
    next[index] = neighbor;
    next[index + by] = id;
    setDraft(next);
  };
  const save = async () => {
    if (!draft || saving.current) return;
    saving.current = true;
    setBusy(true);
    setFailed(false);
    try {
      await savePinnedApps(draft);
      setDraft(null);
      editButton.current?.focus({ preventScroll: true });
    } catch {
      setFailed(true);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  return (
    <Screen header={<AppHeader title="SruNal" leadingIcon="apps" onBack={draft ? close : undefined} />}>
      <section data-tab-scroll-ready={!checkingApps} className="catalogue">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pb-4">
          <h2>{t('apps')}</h2>
          {me && <button ref={editButton} type="button" aria-expanded={draft !== null}
            aria-controls={draft ? 'catalogue-pins' : undefined} aria-disabled={busy}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-body-secondary-strong text-accent focus-visible:ring-2 focus-visible:ring-accent"
            onClick={() => { if (draft) close(); else setDraft([...pinned]); }}>
            <Icon name="settings" size={19} />{draft ? t('close') : copy.edit}
          </button>}
        </div>
        {draft && <div id="catalogue-pins" className="mb-4">
          <Card className="gap-2 rounded-2xl border border-line p-3">
            <h3 className="px-1 text-body-strong text-ink">{copy.title}</h3>
            <ul className="divide-y divide-line">
              {orderedApps(draft, canUseZen).map(app => {
                const index = draft.indexOf(app.id);
                return <li key={app.id} className="flex items-center gap-1">
                  <label className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-1 text-body-secondary-strong">
                    <input type="checkbox" className="size-5 shrink-0 accent-accent" checked={index >= 0} disabled={busy}
                      onChange={event => setDraft(event.target.checked ? [...draft, app.id] : draft.filter(id => id !== app.id))} />
                    {app.title}
                  </label>
                  {index >= 0 && <>
                    <button type="button" className={moveClass} onClick={() => move(index, -1)} disabled={busy || index === 0}
                      aria-label={`${app.title} · ${copy.up}`}><Icon name="expand_less" /></button>
                    <button type="button" className={moveClass} onClick={() => move(index, 1)} disabled={busy || index === draft.length - 1}
                      aria-label={`${app.title} · ${copy.down}`}><Icon name="expand_more" /></button>
                  </>}
                </li>;
              })}
            </ul>
            {failed && <span role="alert"><FieldError>{t('saveFailed')}</FieldError></span>}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <SecondaryButton disabled={busy || !draft.length} onClick={() => setDraft([])}>{copy.reset}</SecondaryButton>
              <PrimaryButton progress={busy} onClick={() => void save()}>{t('save')}</PrimaryButton>
            </div>
          </Card>
        </div>}
        <ul className="catalogue-grid">
          {cards.map(app => (
            <li key={app.id}>
              <Link to={app.path} className="catalogue-card" data-app={app.id}>
                <span className="catalogue-card-top">
                  <Icon name={CARD_MOTIFS[app.id]} size={76} className="catalogue-card-motif" />
                  <span className="catalogue-card-icon"><Icon name={app.icon} size={24} /></span>
                </span>
                <span className="catalogue-copy">
                  <span className="catalogue-card-name">
                    <strong>{app.title}</strong>
                    {app.id === 'zen' ? <span className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning">ALPHA</span> : null}
                    <Icon name={pinned.includes(app.id) ? 'bookmark' : 'arrow_forward'} size={16} className="catalogue-card-arrow" />
                  </span>
                  <small>{t(app.tagline)}</small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
        <SupportBlock />
      </section>
    </Screen>
  );
}
