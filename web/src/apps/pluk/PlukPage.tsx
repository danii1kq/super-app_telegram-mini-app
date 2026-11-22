import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '@/app/session';
import { BackButton } from '@/shared/telegram/hooks';
import { hasNativeBackButton } from '@/shared/telegram/sdk';
import { Icon } from '@/shared/ui';
import { AquariumWater } from './AquariumWater';
import { PixelRoom } from './PixelRoom';
import { useFoodPacket } from './useFoodPacket';
import './pluk.css';
import './packet.css';

const DECOR = [
  { id: 'sand', opensAt: 0, icon: 'water' },
  { id: 'reeds', opensAt: 2, icon: 'potted_plant' },
  { id: 'stones', opensAt: 5, icon: 'image' },
  { id: 'lantern', opensAt: 9, icon: 'light' },
] as const;

const FISH = [
  { id: 'gold', kind: 'gold', opensAt: 0, growsAt: 3 },
  { id: 'pearl', kind: 'pearl', opensAt: 3, growsAt: 7 },
  { id: 'blue', kind: 'blue', opensAt: 6, growsAt: 10 },
] as const;

type Decor = typeof DECOR[number]['id'];
type Save = { name: string; meals: number; decor: Decor; day: boolean; sound: boolean };
type Language = 'ru' | 'kk' | 'en';

const copy = {
  ru: {
    title: 'Плюк', back: 'Назад в SruGame', name: 'Искра', rename: 'Имя рыбки', save: 'Сохранить',
    young: 'Малёк', adult: 'Взрослая рыбка', tank: 'Мой аквариум', feed: 'Покормить', decor: 'Декор',
    day: 'День', night: 'Ночь', mute: 'Выключить звук', unmute: 'Включить звук', feeding: 'Рыбки плывут на корм…',
    packet: 'Корм', tap: 'Зажми пакетик и веди его вдоль стекла', bite: 'Корм пойман!', newFish: 'Новая рыбка в аквариуме!',
    grown: 'Рыбка подросла!', newDecor: 'Открылось новое украшение', next: 'До следующего открытия',
    done: 'Все рыбки выросли', portions: 'кормлений', fishCount: 'Рыбок',
    sand: 'Песчаное дно', reeds: 'Водоросли', stones: 'Речные камни', lantern: 'Лунный фонарь',
  },
  kk: {
    title: 'Плюк', back: 'SruGame-ге қайту', name: 'Ұшқын', rename: 'Балықтың аты', save: 'Сақтау',
    young: 'Шабақ', adult: 'Ересек балық', tank: 'Менің аквариумым', feed: 'Жем беру', decor: 'Әшекейлер',
    day: 'Күндіз', night: 'Түн', mute: 'Дыбысты өшіру', unmute: 'Дыбысты қосу', feeding: 'Балықтар жемге жүзіп барады…',
    packet: 'Жем', tap: 'Жем қалтасын басып ұстап, әйнек бойымен жылжыт', bite: 'Жем ұсталды!', newFish: 'Аквариумға жаңа балық келді!',
    grown: 'Балық өсті!', newDecor: 'Жаңа әшекей ашылды', next: 'Келесі жаңалыққа дейін',
    done: 'Барлық балық өсті', portions: 'рет жем беру', fishCount: 'Балық саны',
    sand: 'Құмды түп', reeds: 'Балдырлар', stones: 'Өзен тастары', lantern: 'Ай шамы',
  },
  en: {
    title: 'Pluk', back: 'Back to SruGame', name: 'Ember', rename: 'Fish name', save: 'Save',
    young: 'Fry', adult: 'Adult fish', tank: 'My aquarium', feed: 'Feed', decor: 'Decor',
    day: 'Day', night: 'Night', mute: 'Mute sound', unmute: 'Enable sound', feeding: 'The fish are coming for food…',
    packet: 'Food', tap: 'Hold the packet and slide it along the glass', bite: 'Food caught!', newFish: 'A new fish has arrived!',
    grown: 'A fish has grown!', newDecor: 'A new decoration is available', next: 'Until the next discovery',
    done: 'All fish are fully grown', portions: 'feedings', fishCount: 'Fish',
    sand: 'Sandy floor', reeds: 'Water plants', stones: 'River stones', lantern: 'Moon lantern',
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
      day: value.day === true,
      sound: value.sound === true,
    };
  } catch {
    return initial;
  }
}

function plop(audio: AudioContext) {
  if (audio.state !== 'running') return;
  const time = audio.currentTime;
  const oscillator = audio.createOscillator();
  const volume = audio.createGain();
  oscillator.frequency.setValueAtTime(440, time);
  oscillator.frequency.exponentialRampToValueAtTime(230, time + 0.11);
  volume.gain.setValueAtTime(0.001, time);
  volume.gain.exponentialRampToValueAtTime(0.095, time + 0.017);
  volume.gain.exponentialRampToValueAtTime(0.001, time + 0.16);
  oscillator.connect(volume).connect(audio.destination);
  oscillator.start(time);
  oscillator.stop(time + 0.17);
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
  const [showDecor, setShowDecor] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(state.name);
  const uneatenGestures = useRef(new Set<number>());
  const mealCount = useRef(state.meals);
  const lastSound = useRef(-Infinity);
  const audio = useRef<AudioContext | null>(null);

  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(state)); } catch { /* Storage may be disabled. */ }
  }, [key, state]);
  useEffect(() => () => { void audio.current?.close().catch(() => {}); }, []);

  function resumeSound() {
    if (!window.AudioContext) return;
    try {
      audio.current ??= new AudioContext();
      if (audio.current.state === 'suspended') void audio.current.resume().catch(() => {});
    } catch { /* Still playable when audio is unavailable. */ }
  }

  const packet = useFoodPacket(id => {
    // Old uneaten portions eventually sink and disappear from the simulation.
    uneatenGestures.current.delete(id - 128);
    uneatenGestures.current.add(id);
    if (state.sound) resumeSound();
    setMessage(words.feeding);
  });

  useEffect(() => {
    if (!message || packet.pouring) return;
    const timeout = window.setTimeout(() => setMessage(''), 3000);
    return () => window.clearTimeout(timeout);
  }, [message, packet.pouring]);

  const onBite = useCallback((id: number) => {
    if (state.sound && audio.current && performance.now() - lastSound.current > 160) {
      lastSound.current = performance.now();
      plop(audio.current);
    }
    if (!uneatenGestures.current.delete(id)) return;
    const meals = ++mealCount.current;
    setState(previous => ({ ...previous, meals }));
    if (FISH.some(fish => fish.opensAt === meals)) setMessage(words.newFish);
    else if (FISH.some(fish => fish.growsAt === meals)) setMessage(words.grown);
    else if (DECOR.some(item => item.opensAt === meals)) setMessage(words.newDecor);
    else setMessage(words.bite);
  }, [state.sound, words]);

  const fish = FISH.filter(item => item.opensAt <= state.meals)
    .map(item => ({ ...item, grown: state.meals >= item.growsAt }));
  const next = milestones.find(value => value > state.meals);
  const previous = milestones.filter(value => value <= state.meals).at(-1) ?? 0;
  const progress = next ? (state.meals - previous) / (next - previous) : 1;

  return (
    <main className="pluk-page">
      <BackButton onClick={() => navigate('/apps/game')} />
      <div className="pluk-inner">
        <header className="pluk-header">
          {!hasNativeBackButton()
            ? <Link aria-label={words.back} className="pluk-round" to="/apps/game"><Icon name="arrow_back" size={21} /></Link>
            : <span />}
          <h1>{words.title}</h1>
          <button
            aria-label={state.sound ? words.mute : words.unmute}
            aria-pressed={state.sound}
            className="pluk-round"
            type="button"
            onClick={() => {
              if (!state.sound) resumeSound();
              setState(previousState => ({ ...previousState, sound: !previousState.sound }));
            }}
          ><Icon name={state.sound ? 'volume_up' : 'volume_off'} size={21} /></button>
        </header>

        <div className="pluk-diorama" ref={packet.scene} data-day={state.day} data-pouring={packet.pouring}>
          <PixelRoom day={state.day} />
          <div className="pluk-stand" aria-hidden="true" />
          <div className="pluk-glass">
            <div className="pluk-waterbox" ref={packet.tank}>
              <div className="pluk-waterlight" aria-hidden="true" />
              <div className="pluk-gravel" aria-hidden="true" />
              <div className={'pluk-aquascape pluk-aquascape--' + state.decor} aria-hidden="true">
                <i /><i /><i /><i /><i />
              </div>
              <AquariumWater ref={packet.water} fish={fish} onBite={onBite} />
              <div className="pluk-reflection" aria-hidden="true" />
              <button className="pluk-hitbox" data-aim="water" type="button" aria-label={words.feed} {...packet.handlers} />
            </div>
            <div className="pluk-hood" aria-hidden="true" />
          </div>
          <button className="pluk-packet" type="button" aria-label={words.tap} {...packet.handlers}>
            <span className="pluk-sachet" aria-hidden="true">
              <span className="pluk-sachet-fish">‹)))‹</span>
              <b>{words.packet}</b>
              <span className="pluk-sachet-stripe" />
            </span>
          </button>
        </div>

        <div className="pluk-status" role="status">{message || words.tap}</div>

        <div className="pluk-controls">
          <button className="pluk-control pluk-control--feed" type="button" {...packet.handlers}>
            <Icon name="water" size={21} />{words.feed}
          </button>
          <button className="pluk-control" type="button" aria-expanded={showDecor} aria-controls={showDecor ? 'pluk-decor' : undefined} onClick={() => setShowDecor(value => !value)}>
            <Icon name="potted_plant" size={20} />{words.decor}
          </button>
          <button className="pluk-control" type="button" aria-pressed={state.day} onClick={() => setState(value => ({ ...value, day: !value.day }))}>
            <Icon name={state.day ? 'sunny' : 'star'} size={20} />{state.day ? words.day : words.night}
          </button>
        </div>

        {showDecor && (
          <section className="pluk-decor" id="pluk-decor" aria-label={words.decor}>
            {DECOR.map(item => {
              const left = item.opensAt - state.meals;
              return <button key={item.id} type="button" aria-pressed={state.decor === item.id} disabled={left > 0}
                onClick={() => setState(value => ({ ...value, decor: item.id }))}>
                <Icon name={left > 0 ? 'lock' : item.icon} size={21} />
                <span>{words[item.id]}{left > 0 && <small>{feedingCount(left, lang)}</small>}</span>
              </button>;
            })}
          </section>
        )}

        <section className="pluk-journal" aria-label={words.tank}>
          <div className="pluk-journal-row">
            <div className="pluk-fish-marker" aria-hidden="true"><i /></div>
            {editing ? (
              <form className="pluk-name-form" onSubmit={event => {
                event.preventDefault();
                const name = draft.trim();
                if (!name) return;
                setState(value => ({ ...value, name }));
                setEditing(false);
              }}>
                <input type="text" autoFocus aria-label={words.rename} maxLength={24} value={draft}
                  onChange={event => setDraft(event.target.value)} onKeyDown={event => { if (event.key === 'Escape') setEditing(false); }} />
                <button type="submit" className="pluk-round" aria-label={words.save} disabled={!draft.trim()}><Icon name="check" size={19} /></button>
              </form>
            ) : (
              <div className="pluk-fish-name">
                <button type="button" aria-label={words.rename + ': ' + state.name} onClick={() => { setDraft(state.name); setEditing(true); }}>
                  <strong>{state.name}</strong><Icon name="edit" size={14} />
                </button>
                <span>{state.meals >= FISH[0].growsAt ? words.adult : words.young}</span>
              </div>
            )}
            <div className="pluk-fish-count"><strong>{fish.length}</strong><span>{words.fishCount}</span></div>
          </div>

          <div className="pluk-progress" aria-label={next ? words.next : words.done}>
            <div>
              <span>{next ? words.next : words.done}</span>
              {next && <strong>{feedingCount(next - state.meals, lang)}</strong>}
            </div>
            <progress max={1} value={progress} aria-label={words.next} />
          </div>
        </section>
      </div>
    </main>
  );
}

export function PlukPage() {
  const { me } = useSession();
  return <Aquarium account={me?.id ?? 'guest'} key={me?.id ?? 'guest'} lang={me?.lang ?? 'ru'} />;
}
