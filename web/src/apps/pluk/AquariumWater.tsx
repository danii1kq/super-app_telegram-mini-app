import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';

type Fish = { id: string; kind: 'gold' | 'blue' | 'pearl'; grown: boolean };
export type WaterHandle = { sprinkle: (gestureId: number, x: number) => void };
type Props = { ref: Ref<WaterHandle>; fish: readonly Fish[]; onBite: (gestureId: number) => void };

type Flake = {
  batch: number; x: number; y: number; vx: number; fall: number;
  phase: number; size: number; age: number; bottom: number; ripple: boolean;
};
type Bubble = { x: number; y: number; age: number; phase: number; radius: number; rise: number };
/**
 * A fish with a personality.
 *
 * The first version gave every fish the same slow drift toward a random point,
 * which reads as a screensaver rather than as an animal. A real fish patrols at
 * its own pace, holds its own depth, darts when something startles it, hovers to
 * look at things, and beats its tail faster the faster it goes. Those five
 * numbers are what make three fish look like three fish.
 */
type Swimmer = Fish & {
  x: number; y: number; vx: number; vy: number; face: number; heading: number; phase: number;
  goalX: number; goalY: number; wanderAt: number; hungryAt: number; target?: Flake;
  /** Cruising speed, as a share of the tank width per second. */
  cruise: number;
  /** The depth band this fish likes, 0 = surface, 1 = gravel. */
  depth: number;
  /** How often it darts off for no reason, in seconds. */
  dartAt: number;
  /** How long it holds still to look at something. */
  hoverUntil: number;
  /** Tail beat rate at cruise, in radians per second. */
  tempo: number;
};
const palettes = {
  gold: { body: '#6cffff', eye: '#dcffff', tail: 7, bars: 3 },
  pearl: { body: '#ebacf7', eye: '#fff2ff', tail: 8, bars: 2 },
  blue: { body: '#71bdff', eye: '#e2f4ff', tail: 5, bars: 4 },
};
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const between = (low: number, high: number) => low + Math.random() * (high - low);
const TAU = Math.PI * 2;
const MAX_FLAKES = 90;
const sizeOf = (f: Fish, width: number) => clamp(width / 150, 1.05, 2.1) * (f.grown ? 1.2 : 1);

function drawSwimmer(ctx: CanvasRenderingContext2D, f: Swimmer, w: number, h: number, time: number) {
  const p = palettes[f.kind];
  const unit = sizeOf(f, w);
  const beat = Math.sin(f.phase);
  const tip = beat * 1.8;
  const pitch = clamp(f.vy * f.heading, -.44, .44);
  ctx.save();
  ctx.translate(f.x * w, f.y * h);
  ctx.rotate(pitch);
  ctx.scale(f.face * unit, unit);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = ctx.shadowColor = p.body;
  ctx.shadowBlur = unit * 2.8;
  ctx.beginPath();
  ctx.moveTo(-8 - p.tail * .55, -2.8 + tip);
  ctx.lineTo(-8.4, beat * .6);
  ctx.lineTo(-8 - p.tail * .55, 2.8 + tip);
  for (let i = 0; i < p.bars; i++) {
    const x = -6.2 + i * 3.3;
    const height = 1.6 + i * .55;
    ctx.moveTo(x, -height);
    ctx.quadraticCurveTo(x + 1.9 + beat * .45, 0, x, height);
  }
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(4.9, -3.3);
  ctx.quadraticCurveTo(8.3, -3.9, 11.8, -.5);
  ctx.quadraticCurveTo(9.1, 3.2, 5, 3.05 + (f.hungryAt > time ? .9 : 0));
  ctx.stroke();
  ctx.fillStyle = p.eye;
  ctx.fillRect(7.6, -1.55, 1.4, 1.4);
  ctx.restore();
}

export function AquariumWater({ ref, fish, onBite }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<{ sprinkle: WaterHandle['sprinkle']; residents: (list: readonly Fish[]) => void }>(null);
  const eat = useRef(onBite);
  useEffect(() => { eat.current = onBite; }, [onBite]);
  useImperativeHandle(ref, () => ({ sprinkle(id, x) { engine.current?.sprinkle(id, x); } }), []);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const flakes: Flake[] = [];
    const bubbles: Bubble[] = [];
    let fishList: Swimmer[] = [];
    let w = 1, h = 1;
    let time = 0, previous = 0, frameId = 0, nextBubble = .2;

    function schedule() {
      if (!frameId && !document.hidden) frameId = requestAnimationFrame(frame);
    }
    function bubble(x: number, y: number, small = false) {
      if (bubbles.length >= 24) return;
      bubbles.push({ x, y, age: 0, phase: between(0, TAU), radius: small ? between(1, 2) : between(1.4, 3.4), rise: between(.13, .2) });
    }

    function frame(now: number) {
      frameId = 0;
      const dt = previous ? clamp((now - previous) / 1000, 0, .05) : .016;
      previous = now;
      time += dt;
      // Kept so a preference change re-schedules a frame; the scene never freezes.
      ctx!.clearRect(0, 0, w, h);

      for (let i = flakes.length - 1; i >= 0; i--) {
        const flake = flakes[i]!;
        flake.age += dt;
        flake.vx *= Math.exp(-dt * 2.2);
        if (flake.y < .91) {
          flake.x = clamp(flake.x + (flake.vx + Math.sin(flake.phase + flake.age * 2.4) * .018) * dt, .045, .955);
          flake.y = Math.min(.91, flake.y + (flake.fall + .36 * Math.exp(-flake.age * 5)) * dt);
        } else {
          flake.bottom += dt;
          if (flake.bottom > 1.35) flakes.splice(i, 1);
        }
      }

      for (const swimmer of fishList) {
        const mouth = 11.8 * sizeOf(swimmer, w);
        if (swimmer.target && !flakes.includes(swimmer.target)) swimmer.target = undefined;

        // Look for food whenever it is hungry. This is the only part that
        // depends on food existing; everything below runs all the time.
        if (!swimmer.target && time >= swimmer.hungryAt) {
          let best = Infinity;
          for (const f of flakes) {
            if (f.y < .04 || f.bottom > .8) continue;
            const dx = (f.x - swimmer.x) * w;
            const dy = (f.y - swimmer.y) * h;
            const occupied = fishList.some(other => other !== swimmer && other.target === f);
            const score = dx * dx + dy * dy + (occupied ? w * w : 0);
            if (score < best) { best = score; swimmer.target = f; }
          }
          if (swimmer.target && Math.abs((swimmer.target.x - swimmer.x) * w) > mouth * .5) {
            swimmer.heading = swimmer.target.x >= swimmer.x ? 1 : -1;
          }
        }

        const food = swimmer.target;

        // --- Decide where to go. Four moods, chosen by the fish itself.
        if (food) {
          // Chase.
          swimmer.goalX = food.x - swimmer.heading * mouth / w;
          swimmer.goalY = food.y;
        } else if (time < swimmer.hoverUntil) {
          // Hover: hold position and drift a little, tail beating slowly.
          swimmer.goalX = swimmer.x + Math.sin(time * .7 + swimmer.phase) * .004;
          swimmer.goalY = swimmer.y + Math.cos(time * .55 + swimmer.phase) * .003;
        } else if (time >= swimmer.dartAt) {
          // Dart: a quick burst to a new spot, then back to cruising.
          swimmer.goalX = between(.1, .9);
          swimmer.goalY = clamp(swimmer.depth + between(-.16, .16), .12, .86);
          swimmer.dartAt = time + between(3.5, 9);
          swimmer.hoverUntil = time + between(.5, 1.6);
          swimmer.wanderAt = swimmer.hoverUntil + between(.2, .6);
        } else if (time >= swimmer.wanderAt) {
          // Patrol: pick a new point inside this fish's own depth band.
          swimmer.goalX = between(.1, .9);
          swimmer.goalY = clamp(swimmer.depth + between(-.1, .1), .12, .86);
          swimmer.wanderAt = time + between(2.2, 5.5);
        }

        // --- Steer. Food is urgent; everything else is unhurried.
        const aimX = (swimmer.goalX - swimmer.x) * w;
        const aimY = (swimmer.goalY - swimmer.y) * h;
        const distance = Math.max(1, Math.hypot(aimX, aimY));
        const darting = !food && time >= swimmer.dartAt - .01 && distance > w * .25;
        const topSpeed = w * (food ? .78 : darting ? .5 : swimmer.cruise);
        // A fish eases into a stop rather than snapping to it.
        const speed = Math.min(distance * (food ? 6.4 : 2.2), topSpeed);
        const turn = 1 - Math.exp(-dt * (food ? 11 : darting ? 6 : 2.6));
        swimmer.vx += (aimX / distance * speed / w - swimmer.vx) * turn;
        swimmer.vy += (aimY / distance * speed / h - swimmer.vy) * turn;

        // --- Keep a little personal space: fish do not swim through each other.
        for (const other of fishList) {
          if (other === swimmer) continue;
          const dx = (other.x - swimmer.x) * w;
          const dy = (other.y - swimmer.y) * h;
          const gap = Math.hypot(dx, dy);
          const personal = mouth * 1.5;
          if (gap > 0.01 && gap < personal) {
            const push = (1 - gap / personal) * .55;
            swimmer.vx -= (dx / gap) * push * dt;
            swimmer.vy -= (dy / gap) * push * dt;
          }
        }

        if (Math.abs(swimmer.vx) > .012) swimmer.heading = Math.sign(swimmer.vx);
        swimmer.face += (swimmer.heading - swimmer.face) * (1 - Math.exp(-9 * dt));
        swimmer.x = clamp(swimmer.x + swimmer.vx * dt, mouth / w, 1 - mouth / w);
        swimmer.y = clamp(swimmer.y + swimmer.vy * dt, .05, .9);

        // --- Tail beat follows effort: idle is slow, a dart is a flick.
        const effort = Math.hypot(swimmer.vx, swimmer.vy) / Math.max(.001, swimmer.cruise);
        swimmer.phase += dt * swimmer.tempo * (0.55 + Math.min(2.6, effort) * 1.5);

        if (food) {
          const pitch = clamp(swimmer.vy * swimmer.heading, -.44, .44);
          const noseX = swimmer.x * w + Math.cos(pitch) * mouth * swimmer.face;
          const noseY = swimmer.y * h + Math.sin(pitch) * mouth * swimmer.face;
          if (Math.hypot(food.x * w - noseX, food.y * h - noseY) < Math.max(3.1, mouth * .34)) {
            const index = flakes.indexOf(food);
            if (index >= 0) {
              flakes.splice(index, 1);
              bubble(food.x, food.y, true);
              swimmer.hungryAt = time + between(.18, .32);
              eat.current(food.batch);
            }
            swimmer.target = undefined;
          }
        }
      }

      // Bubbles come from the fish and from the plants on the gravel, so the
      // tank is alive even when every fish happens to be hovering.
      if (time >= nextBubble) {
        const source = fishList.length ? fishList[Math.floor(Math.random() * fishList.length)] : undefined;
        if (source && Math.random() < .62) {
          bubble(source.x + source.face * 10 * sizeOf(source, w) / w, source.y - .025);
        } else {
          bubble(between(.12, .88), .93, Math.random() < .5);
        }
        nextBubble = time + between(.32, .95);
      }
      for (let i = bubbles.length - 1; i >= 0; i--) {
        const b = bubbles[i]!;
        b.age += dt;
        const by = b.y - b.age * b.rise;
        if (by < .025) { bubbles.splice(i, 1); continue; }
        const bx = (b.x + Math.sin(b.age * 3 + b.phase) * .012) * w;
        ctx!.globalAlpha = Math.min(.85, b.age * 5, by * 12);
        ctx!.lineWidth = 1;
        ctx!.strokeStyle = '#68c9ff';
        ctx!.beginPath();
        ctx!.arc(bx, by * h, b.radius, 0, TAU);
        ctx!.stroke();
      }
      ctx!.globalAlpha = 1;
      for (const swimmer of fishList) drawSwimmer(ctx!, swimmer, w, h, time);

      for (const f of flakes) {
        if (f.ripple && f.age > .07 && f.age < .4) {
          const progress = (f.age - .07) / .33;
          ctx!.globalAlpha = .38 * (1 - progress);
          ctx!.strokeStyle = '#a6f9f4';
          ctx!.lineWidth = .8;
          ctx!.beginPath();
          ctx!.ellipse(f.x * w, .026 * h, 2 + progress * 9, 1 + progress * 1.4, 0, 0, TAU);
          ctx!.stroke();
        }
        ctx!.globalAlpha = 1 - clamp(f.bottom / 1.35, 0, 1);
        ctx!.fillStyle = Math.sin(f.phase) < 0 ? '#ffbe57' : '#ffdd80';
        ctx!.save();
        ctx!.translate(f.x * w, f.y * h);
        ctx!.rotate(f.phase + Math.sin(f.age * 4) * .7);
        ctx!.fillRect(-f.size / 2, -f.size / 2, f.size, f.size * .73);
        ctx!.restore();
      }
      ctx!.globalAlpha = 1;
      // Always keep the loop alive: the tank is the content, and a frozen tank
      // is a broken one, not a calmer one.
      schedule();
    }

    function size() {
      const r = el!.getBoundingClientRect();
      w = Math.max(1, r.width); h = Math.max(1, r.height);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el!.width = Math.round(w * dpr); el!.height = Math.round(h * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      schedule();
    }
    function visibility() {
      previous = 0;
      schedule();
    }
    engine.current = {
      residents(list) {
        fishList = list.map((f, i) => {
          const previousFish = fishList.find(s => s.id === f.id);
          return previousFish ? Object.assign(previousFish, f) : {
            ...f, x: .4 + i * .1, y: .49 + Math.sin(i * 2) * .2, vx: 0, vy: 0, face: 1, heading: 1,
            phase: i * 2.2, goalX: .7, goalY: .47, wanderAt: time + 1, hungryAt: 0,
            // Three different animals: one quick and shallow, one slow and deep,
            // one in between. The numbers are per fish, not per species, so a
            // second gold fish still behaves like its own fish.
            cruise: .085 + (i % 3) * .028 + Math.random() * .02,
            depth: .34 + (i % 3) * .16,
            dartAt: time + 2 + i * 1.7 + Math.random() * 2,
            hoverUntil: 0,
            tempo: 5.4 + (i % 3) * 1.9,
          };
        });
        schedule();
      },
      sprinkle(id, x) {
        if (document.hidden || !Number.isFinite(x)) return;
        const count = Math.min(MAX_FLAKES - flakes.length, Math.random() < .35 ? 2 : 3);
        for (let i = 0; i < count; i++) {
          flakes.push({ batch: id, x: clamp(x + between(-.018, .018), .06, .94), y: between(-.034, .01),
            vx: between(-.17, .17), fall: between(.065, .125), phase: between(0, TAU),
            size: between(2.2, 3.9) * clamp(w / 250, .86, 1.35), age: 0, bottom: 0, ripple: i === 0 });
        }
        schedule();
      },
    };
    const observer = new ResizeObserver(size);
    observer.observe(el);
    size();
    document.addEventListener('visibilitychange', visibility);
    motion.addEventListener('change', schedule);
    return () => {
      engine.current = null;
      cancelAnimationFrame(frameId);
      observer.disconnect();
      document.removeEventListener('visibilitychange', visibility);
      motion.removeEventListener('change', schedule);
    };
  }, []);
  useEffect(() => { engine.current?.residents(fish); }, [fish]);

  return <canvas ref={canvas} className="pluk-water" aria-hidden="true"
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}

