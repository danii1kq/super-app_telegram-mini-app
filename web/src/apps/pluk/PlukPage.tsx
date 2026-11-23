import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { BackButton } from '@/shared/telegram/hooks';
import { hasNativeBackButton } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { AquariumWater } from './AquariumWater';
import type { Fish } from './AquariumWater';
import { PixelRoom } from './PixelRoom';
import { useFoodPacket } from './useFoodPacket';
import { createSound } from './sound';
import './pluk.css';
import './packet.css';
import './castle.css';

const DECOR = [
  { id: 'sand', opensAt: 0, icon: 'water' },
  { id: 'reeds', opensAt: 2, icon: 'potted_plant' },
  { id: 'stones', opensAt: 5, icon: 'image' },
  { id: 'lantern', opensAt: 9, icon: 'light' },
  { id: 'castle', opensAt: 11, icon: 'fort' },
] as const;

const FISH = [
  { id: 'gold', kind: 'gold', opensAt: 0, growsAt: 3 },
  { id: 'pearl', kind: 'pearl', opensAt: 3, growsAt: 7 },
  { id: 'blue', kind: 'blue', opensAt: 6, growsAt: 10 },
  { id: 'school', kind: 'school', opensAt: 12, growsAt: 17 },
  { id: 'bottom', kind: 'bottom', opensAt: 16, growsAt: 24 },
  { id: 'curious', kind: 'curious', opensAt: 22, growsAt: 30 },
] as const satisfies readonly { id: string; kind: Fish['kind']; opensAt: number; growsAt: number }[];

type Decor = typeof DECOR[number]['id'];
type Save = { name: string; meals: number; decor: Decor; day: boolean; sound: boolean };
type Language = 'ru' | 'kk' | 'en';

const copy = {
  ru: {
    title: 'Плюк', back: 'Назад в SruGame', name: 'Искра', rename: 'Имя рыбки', save: 'Сохранить',
    young: 'Малёк', adult: 'Взрослая рыбка', tank: 'Мой аквариум', feed: 'Покормить', decor: 'Декор',
    day: 'День', night: 'Ночь', mute: 'Выключить звук', unmute: 'Включить звук', feeding: 'Рыбки плывут на корм…',
    packet: 'Корм', tap: 'Тапни по воде или подними пакетик', bite: 'Корм пойман!', newFish: 'Новая рыбка в аквариуме!',
    grown: 'Рыбка подросла!', newDecor: 'Открылось новое украшение', next: 'До следующего открытия',
    done: 'Все рыбки выросли', portions: 'кормлений', fishCount: 'Рыбок',
    sand: 'Песчаное дно', reeds: 'Водоросли', stones: 'Речные камни', lantern: 'Лунный фонарь',
    castle: 'Замок', shelter: 'Укрытие для рыбок',
    menu: 'Меню', close: 'Закрыть', sound: 'Звук', light: 'Освещение',
    pouring: 'Сыпем корм… осталось {n}', empty: 'Пакетик пуст, подожди немного',
    away: 'Подними уголок над водой', grabHint: 'Подними пакетик над водой и веди вдоль стекла',
    collection: 'Коллекция', of: 'из',
    pearl: 'Жемчужинка', blue: 'Синяя рыбка', school: 'Стайная рыбка', bottom: 'Донная рыбка', curious: 'Любопытная рыбка',
  },
  kk: {
    title: 'Плюк', back: 'SruGame-ге қайту', name: 'Ұшқын', rename: 'Балықтың аты', save: 'Сақтау',
    young: 'Шабақ', adult: 'Ересек балық', tank: 'Менің аквариумым', feed: 'Жем беру', decor: 'Әшекейлер',
    day: 'Күндіз', night: 'Түн', mute: 'Дыбысты өшіру', unmute: 'Дыбысты қосу', feeding: 'Балықтар жемге жүзіп барады…',
    packet: 'Жем', tap: 'Суға түрт немесе жем қалтасын көтер', bite: 'Жем ұсталды!', newFish: 'Аквариумға жаңа балық келді!',
    grown: 'Балық өсті!', newDecor: 'Жаңа әшекей ашылды', next: 'Келесі жаңалыққа дейін',
    done: 'Барлық балық өсті', portions: 'рет жем беру', fishCount: 'Балық саны',
    sand: 'Құмды түп', reeds: 'Балдырлар', stones: 'Өзен тастары', lantern: 'Ай шамы',
    castle: 'Қамал', shelter: 'Балықтарға арналған пана',
    menu: 'Мәзір', close: 'Жабу', sound: 'Дыбыс', light: 'Жарық',
    pouring: 'Жем себілуде… қалды {n}', empty: 'Қалта бос, сәл күте тұр',
    away: 'Қалтаның бұрышын судан жоғары көтер', grabHint: 'Қалтаны судан жоғары көтеріп, әйнек бойымен жылжыт',
    collection: 'Топтама', of: '/',
    pearl: 'Маржан балық', blue: 'Көк балық', school: 'Үйірлі балық', bottom: 'Түп балығы', curious: 'Әуесқой балық',
  },
  en: {
    title: 'Pluk', back: 'Back to SruGame', name: 'Ember', rename: 'Fish name', save: 'Save',
    young: 'Fry', adult: 'Adult fish', tank: 'My aquarium', feed: 'Feed', decor: 'Decor',
    day: 'Day', night: 'Night', mute: 'Mute sound', unmute: 'Enable sound', feeding: 'The fish are coming for food…',
    packet: 'Food', tap: 'Tap the water or pick up the packet', bite: 'Food caught!', newFish: 'A new fish has arrived!',
    grown: 'A fish has grown!', newDecor: 'A new decoration is available', next: 'Until the next discovery',
    done: 'All fish are fully grown', portions: 'feedings', fishCount: 'Fish',
    sand: 'Sandy floor', reeds: 'Water plants', stones: 'River stones', lantern: 'Moon lantern',
    castle: 'Castle', shelter: 'A hiding spot for fish',
    menu: 'Menu', close: 'Close', sound: 'Sound', light: 'Light',
    pouring: 'Pouring… {n} left', empty: 'The packet is empty, wait a moment',
    away: 'Lift the corner above the water', grabHint: 'Lift the packet over the water and move it along the glass',
    collection: 'Collection', of: 'of',
    pearl: 'Pearlfish', blue: 'Blue fish', school: 'Schooling fish', bottom: 'Bottom dweller', curious: 'Curious fish',
  },
};

const russianPlural = new Intl.PluralRules('ru');

function feedingCount(count: number, lang: Language): string {
  const plural = lang === 'ru' ? russianPlural.select(count) : undefined;
  const label = plural === 'one' ? 'кормление' : plural === 'few' ? 'кормления'
    : lang === 'en' && count === 1 ? 'feeding' : copy[lang].portions;
  return count + ' ' + label;
}

function readSave(key: string, name: string): Save {
  const initial: Save = { name, meals: 0, decor: 'sand', day: false, sound: false };
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return initial;
    const value = JSON.parse(stored) as Partial<Save> | null;
    if (!value || typeof value !== 'object') return initial;
    const meals = Number.isSafeInteger(value.meals) ? Math.max(0, Number(value.meals)) : 0;
    return {
      name: typeof value.name === 'string' ? value.name.trim().slice(0, 24) || name : name,
      meals,
      decor: DECOR.find(item => item.id === value.decor && item.opensAt <= meals)?.id ?? 'sand',
      day: typeof value.day === 'boolean' ? value.day : initial.day,
      sound: value.sound === true,
    };
  } catch {
    return initial;
  }
}

const milestones = [...new Set([
  ...DECOR.map(item => item.opensAt),
  ...FISH.flatMap(item => [item.opensAt, item.growsAt]),
])].sort((a, b) => a - b);

function Aquarium({ account, lang }: { account: string; lang: Language }) {
  const words = copy[lang];
  const navigate = useNavigate();
  const key = 'srunal:pluk:1:' + account;
  const [state, setState] = useState(() => readSave(key, words.name));
  const [message, setMessage] = useState('');
  const [menu, setMenu] = useState(false);
  const [collection, setCollection] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const [closeUp, setCloseUp] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const uneatenGestures = useRef(new Set<number>());
  const mealCount = useRef(state.meals);
  const lastPlop = useRef(-Infinity);
  const sound = useRef(createSound());

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* Storage may be disabled. */ }
  }, [key, state]);
  useEffect(() => () => sound.current.close(), []);
  useEffect(() => {
    if (menu) closeButton.current?.focus();
  }, [menu]);

  function closeMenu() {
    setMenu(false);
    setEditing(false);
    setCollection(false);
    requestAnimationFrame(() => menuButton.current?.focus());
  }

  function resumeSound() {
    sound.current.resume();
  }

  const packet = useFoodPacket(id => {
    // Every pinch is its own portion: it can be eaten, and it counts once.
    uneatenGestures.current.delete(id - 128);
    uneatenGestures.current.add(id);
    if (state.sound) sound.current.splash();
    setMessage(words.feeding);
  });

  useEffect(() => {
    if (packet.grab) {
      setCloseUp(true);
      return;
    }
    if (!closeUp) return;
    const timer = window.setTimeout(() => setCloseUp(false), 2100);
    return () => window.clearTimeout(timer);
  }, [packet.grab, closeUp]);

  useEffect(() => {
    if (!message || packet.pouring) return;
    const timeout = window.setTimeout(() => setMessage(''), 3000);
    return () => window.clearTimeout(timeout);
  }, [message, packet.pouring]);

  const onBite = useCallback((id: number) => {
    // A flake can only be eaten once: the id is removed when it is taken.
    if (!uneatenGestures.current.delete(id)) return;

    if (state.sound && performance.now() - lastPlop.current > 90) {
      lastPlop.current = performance.now();
      sound.current.plop();
    }

    const meals = ++mealCount.current;
    setState(previous => ({ ...previous, meals }));

    const unlocked = FISH.some(fish => fish.opensAt === meals || fish.growsAt === meals)
      || DECOR.some(item => item.opensAt === meals);
    if (unlocked) {
      if (state.sound) sound.current.chime();
      if (FISH.some(fish => fish.opensAt === meals)) setMessage(words.newFish);
      else if (FISH.some(fish => fish.growsAt === meals)) setMessage(words.grown);
      else setMessage(words.newDecor);
    } else {
      setMessage(words.bite);
    }
  }, [state.sound, words]);

  const fish = FISH.filter(item => item.opensAt <= state.meals)
    .map(item => ({ ...item, grown: state.meals >= item.growsAt }));
  const next = milestones.find(value => value > state.meals);
  const previous = milestones.filter(value => value <= state.meals).at(-1) ?? 0;
  const progress = next ? (state.meals - previous) / (next - previous) : 1;

  return (
    <main className="pluk-page">
      <BackButton onClick={() => navigate('/apps/game')} />

      <div className="pluk-stage" ref={packet.scene} data-day={state.day} data-pouring={packet.pouring}
        data-feeding={packet.grab || closeUp} inert={menu}>
        <PixelRoom day={state.day} />
        <div className="pluk-lamp" aria-hidden="true" />
        <div className="pluk-motes" aria-hidden="true">
          <i /><i /><i /><i /><i /><i />
        </div>
        <div className="pluk-glass">
          <div className="pluk-waterbox" ref={packet.tank}>
            <div className="pluk-waterlight" aria-hidden="true" />
            <div className="pluk-gravel" aria-hidden="true" />
            <div className={'pluk-aquascape pluk-aquascape--' + state.decor} aria-hidden="true">
              <i /><i /><i /><i /><i />
            </div>
            <AquariumWater ref={packet.water} fish={fish} decor={state.decor} onBite={onBite} />
            <div className="pluk-reflection" aria-hidden="true" />
            <button className="pluk-hitbox" type="button" aria-label={words.feed} {...packet.waterHandlers} />
          </div>
          <div className="pluk-hood" aria-hidden="true" />
        </div>
        <button
          ref={packet.packet}
          className="pluk-packet"
          type="button"
          aria-label={words.grabHint}
          data-empty={packet.left === 0}
          data-grab={packet.grab}
          data-pour={packet.pouring}
          {...packet.handlers}
        >
          <span className="pluk-sachet" aria-hidden="true">
            <span className="pluk-sachet-fish">‹)))‹</span>
            <b>{words.packet}</b>
            <span className="pluk-sachet-stripe" />
            <span className="pluk-sachet-left" aria-hidden="true">{packet.left}</span>
          </span>
        </button>
      </div>

      <header className="pluk-bar" inert={menu}>
        {!hasNativeBackButton()
          ? <Link aria-label={words.back} className="pluk-round" to="/apps/game"><Icon name="arrow_back" size={21} /></Link>
          : <span />}
        <h1>{words.title}</h1>
        <button
          ref={menuButton}
          aria-label={words.menu}
          aria-expanded={menu}
          aria-haspopup="dialog"
          className="pluk-round"
          type="button"
          onClick={() => setMenu(value => !value)}
        ><span className="pluk-dots" aria-hidden="true"><span /></span></button>
      </header>

      {menu && (
        <>
          <button className="pluk-scrim" type="button" tabIndex={-1} aria-label={words.close} onClick={closeMenu} />
          <div className="pluk-menu" role="dialog" aria-modal="true" aria-label={words.menu}
            onKeyDown={event => {
              if (event.key === 'Escape' && !event.defaultPrevented) closeMenu();
            }}>
            <div className="pluk-menu-head">
              <strong>{words.tank}</strong>
              <span>{fish.length} {words.fishCount}</span>
              <button ref={closeButton} className="pluk-menu-close" type="button" aria-label={words.close} onClick={closeMenu}>
                <Icon name="close" size={20} />
              </button>
            </div>

            {editing ? (
              <form className="pluk-name-form" onSubmit={event => {
                event.preventDefault();
                const name = draft.trim();
                if (!name) return;
                setState(value => ({ ...value, name }));
                setEditing(false);
              }}>
                <input type="text" autoFocus aria-label={words.rename} maxLength={24} value={draft}
                  onChange={event => setDraft(event.target.value)} onKeyDown={event => {
                    if (event.key === 'Escape') { event.preventDefault(); setEditing(false); }
                  }} />
                <button type="submit" className="pluk-round" aria-label={words.save} disabled={!draft.trim()}><Icon name="check" size={19} /></button>
              </form>
            ) : (
              <button type="button" className="pluk-menu-row" onClick={() => { setDraft(state.name); setEditing(true); }}>
                <span>{words.rename}</span>
                <strong>{state.name}<Icon name="edit" size={14} /></strong>
              </button>
            )}

            <div className="pluk-menu-row">
              <span>{state.meals >= FISH[0].growsAt ? words.adult : words.young}</span>
              <strong>{next ? feedingCount(next - state.meals, lang) : words.done}</strong>
            </div>
            <progress className="pluk-menu-progress" max={1} value={progress} aria-label={words.next} />

            <button type="button" className="pluk-menu-row" aria-expanded={collection} aria-controls="pluk-fish-collection"
              onClick={() => setCollection(value => !value)}>
              <span>{words.collection}</span>
              <strong>{fish.length} {words.of} {FISH.length}<Icon name="expand_more" size={18} /></strong>
            </button>
            <ul className="pluk-menu-fish" id="pluk-fish-collection" hidden={!collection}>
              {FISH.map(item => (
                <li key={item.id}>
                  <span className="pluk-species-mark" data-fish={item.kind} aria-hidden="true">{')'}</span>
                  <span>{item.kind === 'gold' ? state.name : words[item.kind]}</span>
                  {item.opensAt > state.meals && <small>{feedingCount(item.opensAt - state.meals, lang)}</small>}
                </li>
              ))}
            </ul>

            <div className="pluk-menu-toggles">
              <button type="button" aria-pressed={state.sound} onClick={() => {
                if (!state.sound) resumeSound();
                setState(previousState => ({ ...previousState, sound: !previousState.sound }));
              }}><Icon name={state.sound ? 'volume_up' : 'volume_off'} size={19} />{words.sound}</button>
              <button type="button" aria-pressed={state.day} onClick={() => setState(value => ({ ...value, day: !value.day }))}>
                <Icon name={state.day ? 'sunny' : 'star'} size={19} />{state.day ? words.day : words.night}
              </button>
            </div>

            <div className="pluk-menu-decor" role="group" aria-label={words.decor}>
              {DECOR.map(item => {
                const left = item.opensAt - state.meals;
                return <button key={item.id} type="button" data-decor={item.id} aria-pressed={state.decor === item.id} disabled={left > 0}
                  onClick={() => setState(value => ({ ...value, decor: item.id }))}>
                  <Icon name={left > 0 ? 'lock' : item.icon} size={19} />
                  <span>{words[item.id]}{left > 0
                    ? <small>{feedingCount(left, lang)}</small>
                    : item.id === 'castle' && <small>{words.shelter}</small>}</span>
                </button>;
              })}
            </div>
          </div>
        </>
      )}

      <div className="pluk-status" role="status" data-away={packet.away}>
        {packet.away
          ? words.away
          : packet.pouring
            ? words.pouring.replace('{n}', String(packet.left))
            : message || (packet.left === 0 ? words.empty : packet.grab ? words.grabHint : words.tap)}
      </div>
    </main>
  );
}

export function PlukPage() {
  const { me } = useSession();
  return <Aquarium account={me?.id ?? 'guest'} key={me?.id ?? 'guest'} lang={me?.lang ?? 'ru'} />;
}
