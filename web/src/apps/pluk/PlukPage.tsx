import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { BackButton } from '@/shared/telegram/hooks';
import { hasNativeBackButton } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { AquariumWater } from './AquariumWater';
import { PixelRoom } from './PixelRoom';
import { useFoodPacket } from './useFoodPacket';
import { createSound } from './sound';
import { FishMark } from './FishMark';
import {
  POOL, SPECIES_BY_ID, PITY, coinsForFlake, eggCost, feedBonus, hatch, nextFeedLevel, ownedFish,
} from './fish';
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

type Decor = typeof DECOR[number]['id'];

/**
 * What a save holds.
 *
 * `meals` is experience and `coins` is money: feeding pays both, and the two
 * are spent differently. `hatched` is the fish that came out of eggs, kept as
 * ids so a save survives a change to the pool.
 */
type Save = {
  name: string;
  meals: number;
  coins: number;
  hatched: string[];
  eggs: number;
  pity: number;
  feed: number;
  decor: Decor;
  day: boolean;
  sound: boolean;
};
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
    gold: 'Золотая рыбка', pearl: 'Жемчужинка', blue: 'Синяя рыбка', school: 'Стайная рыбка', bottom: 'Донная рыбка', curious: 'Любопытная рыбка',
    ember: 'Уголёк', mint: 'Мятная рыбка', violet: 'Фиалковая рыбка', shadow: 'Теневая рыбка',
    koi: 'Кои', ghost: 'Призрачная рыбка',
    coins: 'монет', shop: 'Магазин', egg: 'Яйцо', openEgg: 'Открыть яйцо', feedUp: 'Улучшить корм',
    feedLevel: 'Корм', maxed: 'Максимум', pity: 'До гарантии', notEnough: 'Не хватает монет',
    eggNew: 'Новая рыбка: {name}!', eggDuplicate: 'Попался {name}, вернули монеты',
    feedUpgraded: 'Корм стал лучше: монет за хлопье больше',
    common: 'Обычная', rare: 'Редкая', legendary: 'Легендарная',
    hatch: 'Вылупилась', collect: 'Собрать',
    cooling: 'Пакетик отходит, секунду…',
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
    gold: 'Алтын балық', pearl: 'Маржан балық', blue: 'Көк балық', school: 'Үйірлі балық', bottom: 'Түп балығы', curious: 'Әуесқой балық',
    ember: 'Шоқ балық', mint: 'Жалбыз балық', violet: 'Күлгін балық', shadow: 'Көлеңке балық',
    koi: 'Кои', ghost: 'Елес балық',
    coins: 'монета', shop: 'Дүкен', egg: 'Жұмыртқа', openEgg: 'Жұмыртқаны ашу', feedUp: 'Жемді жақсарту',
    feedLevel: 'Жем', maxed: 'Ең жоғары', pity: 'Кепілдікке дейін', notEnough: 'Монета жетпейді',
    eggNew: 'Жаңа балық: {name}!', eggDuplicate: '{name} түсті, монета қайтарылды',
    feedUpgraded: 'Жем жақсарды: әр хлопьеге монета көбірек',
    common: 'Қарапайым', rare: 'Сирек', legendary: 'Аңыздық',
    hatch: 'Жарып шықты', collect: 'Жинау',
    cooling: 'Қалта демалып жатыр, сәл күт…',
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
    gold: 'Goldfish', pearl: 'Pearlfish', blue: 'Blue fish', school: 'Schooling fish', bottom: 'Bottom dweller', curious: 'Curious fish',
    ember: 'Ember fish', mint: 'Mint fish', violet: 'Violet fish', shadow: 'Shadow fish',
    koi: 'Koi', ghost: 'Ghost fish',
    coins: 'coins', shop: 'Shop', egg: 'Egg', openEgg: 'Open an egg', feedUp: 'Upgrade food',
    feedLevel: 'Food', maxed: 'Maxed', pity: 'Until guaranteed', notEnough: 'Not enough coins',
    eggNew: 'A new fish: {name}!', eggDuplicate: 'A {name}, coins refunded',
    feedUpgraded: 'Better food: more coins per flake',
    common: 'Common', rare: 'Rare', legendary: 'Legendary',
    hatch: 'Hatched', collect: 'Collect',
    cooling: 'The packet is recovering…',
  },
};

const russianPlural = new Intl.PluralRules('ru');

function feedingCount(count: number, lang: Language): string {
  const plural = lang === 'ru' ? russianPlural.select(count) : undefined;
  const label = plural === 'one' ? 'кормление' : plural === 'few' ? 'кормления'
    : lang === 'en' && count === 1 ? 'feeding' : copy[lang].portions;
  return count + ' ' + label;
}

const whole = (value: unknown, fallback = 0) =>
  Number.isSafeInteger(value) ? Math.max(0, Number(value)) : fallback;

function readSave(key: string, name: string): Save {
  const initial: Save = {
    name, meals: 0, coins: 0, hatched: [], eggs: 0, pity: 0, feed: 0,
    decor: 'sand', day: false, sound: false,
  };
  try {
    const stored = localStorage.getItem(key);
    if (!stored) return initial;
    const value = JSON.parse(stored) as Partial<Save> | null;
    if (!value || typeof value !== 'object') return initial;
    const meals = whole(value.meals);
    return {
      name: typeof value.name === 'string' ? value.name.trim().slice(0, 24) || name : name,
      meals,
      // A save from before coins existed starts with the coins its feedings
      // would have paid, so an old player is not poorer than a new one.
      coins: whole(value.coins, meals),
      hatched: Array.isArray(value.hatched)
        ? value.hatched.filter((id): id is string => typeof id === 'string' && SPECIES_BY_ID.has(id))
        : [],
      eggs: whole(value.eggs),
      pity: whole(value.pity),
      feed: whole(value.feed),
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
  ...POOL.flatMap(item => item.opensAt === undefined ? [item.growsAt] : [item.opensAt, item.growsAt]),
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
  // The bite callback is not re-created per feed upgrade, so it reads the level
  // from a ref instead of closing over it.
  const feedRef = useRef(state.feed);
  useEffect(() => { feedRef.current = state.feed; }, [state.feed]);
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

  /**
   * Buy and open one egg.
   *
   * The cost is charged first and the roll happens against the fish the player
   * owns at that moment, so a duplicate can never be a fish the egg itself just
   * handed over. A duplicate pays part of the egg back, and the pity counter
   * climbs until it forces something new.
   */
  function openEgg() {
    const cost = eggCost(state.eggs);
    if (state.coins < cost) return;

    const ownedNow = ownedFish(state.meals, state.hatched);
    const result = hatch(ownedNow, state.pity);
    const refund = result.duplicate ? result.refund : 0;

    setState(previous => ({
      ...previous,
      coins: previous.coins - cost + refund,
      eggs: previous.eggs + 1,
      pity: result.duplicate ? previous.pity + 1 : 0,
      hatched: result.duplicate || previous.hatched.includes(result.species.id)
        ? previous.hatched
        : [...previous.hatched, result.species.id],
    }));

    if (state.sound) {
      if (result.duplicate) sound.current.plop();
      else sound.current.chime();
    }
    setMessage(result.duplicate
      ? words.eggDuplicate.replace('{name}', words[result.species.kind] ?? result.species.id)
      : words.eggNew.replace('{name}', words[result.species.kind] ?? result.species.id));
  }

  /** Buy the next food upgrade. */
  function upgradeFeed() {
    const next = nextFeedLevel(state.feed);
    if (!next || state.coins < next.cost) return;
    setState(previous => ({ ...previous, coins: previous.coins - next.cost, feed: previous.feed + 1 }));
    if (state.sound) sound.current.chime();
    setMessage(words.feedUpgraded);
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

  const onBite = useCallback((id: number, pellet: boolean) => {
    // A flake can only be eaten once: the id is removed when it is taken.
    if (!uneatenGestures.current.delete(id)) return;

    if (state.sound && performance.now() - lastPlop.current > 90) {
      lastPlop.current = performance.now();
      sound.current.plop();
    }

    const meals = ++mealCount.current;
    // Every mouthful pays. A pellet pays a little more, and better food pays
    // more again, so an upgrade is felt on the very next tap.
    const paid = coinsForFlake(feedRef.current, pellet);
    setState(previous => ({ ...previous, meals, coins: previous.coins + paid }));

    const unlocked = POOL.some(fish => fish.opensAt === meals || fish.growsAt === meals)
      || DECOR.some(item => item.opensAt === meals);
    if (unlocked) {
      if (state.sound) sound.current.chime();
      if (POOL.some(fish => fish.opensAt === meals)) setMessage(words.newFish);
      else if (POOL.some(fish => fish.growsAt === meals)) setMessage(words.grown);
      else setMessage(words.newDecor);
    } else {
      setMessage(words.bite);
    }
  }, [state.sound, words]);

  const owned = ownedFish(state.meals, state.hatched);
  const fish = POOL.filter(item => owned.has(item.id))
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
          data-cooling={packet.cooling}
          style={{ '--cooldown': packet.cooldown + 'ms' } as React.CSSProperties}
          {...packet.handlers}
        >
          <span className="pluk-sachet" aria-hidden="true">
            <span className="pluk-sachet-fish">‹)))‹</span>
            <b>{words.packet}</b>
            <span className="pluk-sachet-stripe" />
            <span className="pluk-sachet-left" aria-hidden="true">{packet.left}</span>
            {/* The cooldown, drawn on the sachet itself: a bar that fills while
                the packet recovers, so the wait reads as a rule and not a bug. */}
            <span className="pluk-sachet-cool" />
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
              <span>{state.meals >= POOL[0]!.growsAt ? words.adult : words.young}</span>
              <strong>{next ? feedingCount(next - state.meals, lang) : words.done}</strong>
            </div>
            <progress className="pluk-menu-progress" max={1} value={progress} aria-label={words.next} />

            <button type="button" className="pluk-menu-row" aria-expanded={collection} aria-controls="pluk-fish-collection"
              onClick={() => setCollection(value => !value)}>
              <span>{words.collection}</span>
              <strong>{owned.size} {words.of} {POOL.length}<Icon name="expand_more" size={18} /></strong>
            </button>
            <ul className="pluk-menu-fish" id="pluk-fish-collection" hidden={!collection}>
              {POOL.map(item => {
                const have = owned.has(item.id);
                return (
                  <li key={item.id} data-owned={have} data-rarity={item.rarity}>
                    <FishMark kind={item.kind} size={26} />
                    <span>{have ? (item.kind === 'gold' ? state.name : words[item.kind]) : '???'}</span>
                    <small>{have
                      ? words[item.rarity]
                      : item.opensAt !== undefined
                        ? feedingCount(item.opensAt - state.meals, lang)
                        : words.egg}</small>
                  </li>
                );
              })}
            </ul>

            <div className="pluk-shop" role="group" aria-label={words.shop}>
              <div className="pluk-shop-head">
                <span>{words.shop}</span>
                <strong className="pluk-coins">{state.coins} {words.coins}</strong>
              </div>

              <button type="button" className="pluk-shop-buy" data-buy="egg"
                disabled={state.coins < eggCost(state.eggs)}
                onClick={openEgg}>
                <span className="pluk-egg" aria-hidden="true" />
                <span className="pluk-shop-label">
                  <strong>{words.openEgg}</strong>
                  <small>{eggCost(state.eggs)} {words.coins}</small>
                </span>
              </button>

              {nextFeedLevel(state.feed)
                ? <button type="button" className="pluk-shop-buy" data-buy="feed"
                    disabled={state.coins < nextFeedLevel(state.feed)!.cost}
                    onClick={upgradeFeed}>
                    <span className="pluk-feed-pip" aria-hidden="true" data-level={state.feed + 1} />
                    <span className="pluk-shop-label">
                      <strong>{words.feedUp} · {state.feed + 1}</strong>
                      <small>{nextFeedLevel(state.feed)!.cost} {words.coins} · +{nextFeedLevel(state.feed)!.bonus}</small>
                    </span>
                  </button>
                : <div className="pluk-shop-buy" data-buy="feed" data-maxed="true">
                    <span className="pluk-feed-pip" aria-hidden="true" data-level={state.feed} />
                    <span className="pluk-shop-label">
                      <strong>{words.feedLevel} {state.feed + 1}</strong>
                      <small>{words.maxed} · +{feedBonus(state.feed)}</small>
                    </span>
                  </div>}

              <p className="pluk-shop-pity">
                {words.pity}: {Math.max(0, PITY - state.pity)}
              </p>
            </div>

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
            : message || (packet.left === 0 ? words.empty
              : packet.cooling ? words.cooling
              : packet.grab ? words.grabHint : words.tap)}
      </div>
    </main>
  );
}

export function PlukPage() {
  const { me } = useSession();
  return <Aquarium account={me?.id ?? 'guest'} key={me?.id ?? 'guest'} lang={me?.lang ?? 'ru'} />;
}
