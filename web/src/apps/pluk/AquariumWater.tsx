import { useEffect, useImperativeHandle, useRef, type Ref } from 'react';
import { onAppActivityChange } from '../../../../shared/miniapp';
import { shouldRunCanvas } from './lifecycle.ts';

export type FishKind =
  | 'gold' | 'blue' | 'pearl' | 'school' | 'bottom' | 'curious'
  | 'ember' | 'mint' | 'violet' | 'shadow' | 'koi' | 'ghost';
export type Fish = { id: string; kind: FishKind; grown: boolean };
type Decor = 'sand' | 'reeds' | 'stones' | 'lantern' | 'castle';
export type WaterHandle = {
  sprinkle: (gestureId: number, x: number) => void;
  inspect: (x: number, y: number) => void;
};
type Props = { ref: Ref<WaterHandle>; fish: readonly Fish[]; decor?: Decor; onBite: (gestureId: number, pellet: boolean) => void };

type Flake = {
  batch: number; x: number; y: number; vx: number; fall: number;
  phase: number; drift: number; size: number; age: number; bottom: number; ripple: boolean;
  pellet: boolean;
};
type Bubble = { x: number; y: number; age: number; phase: number; radius: number; rise: number };
type Swimmer = Fish & {
  x: number; y: number; vx: number; vy: number; face: number; heading: number; phase: number;
  goalX: number; goalY: number; wanderAt: number; hungryAt: number; target?: Flake;
  lap: number;
  following: boolean;
  dartAt: number;
  dashUntil: number;
  turnUntil: number;
  glideUntil: number;
  hoverUntil: number;
  checkGlass?: { x: number; y: number; arrivesBy: number };
  inspectingUntil: number;
  inspectAgainAt: number;
};
type Point = { x: number; y: number };
type CastlePhase = 'approach' | 'enter' | 'hidden' | 'exit';
type CastleVisit = {
  swimmer: Swimmer;
  phase: CastlePhase;
  from: Point;
  to: Point;
  since: number;
  until: number;
  opacity: number;
};
export const FISH_PALETTES = {
  gold: { body: '#6cffff', eye: '#dcffff', tail: 7, bars: 3, size: 1, height: 1, depth: .36, cruise: .25, tempo: 5.8, foodDepth: .04 },
  pearl: { body: '#ebacf7', eye: '#fff2ff', tail: 8, bars: 2, size: 1, height: 1.05, depth: .53, cruise: .19, tempo: 6.6, foodDepth: .04 },
  blue: { body: '#71bdff', eye: '#e2f4ff', tail: 5, bars: 4, size: 1, height: 1, depth: .67, cruise: .23, tempo: 7.5, foodDepth: .04 },
  school: { body: '#a9f895', eye: '#efffe1', tail: 7, bars: 3, size: .73, height: .88, depth: .43, cruise: .28, tempo: 9, foodDepth: .028 },
  bottom: { body: '#ffc384', eye: '#fff2cb', tail: 5, bars: 4, size: 1.08, height: .71, depth: .76, cruise: .19, tempo: 4.5, foodDepth: .7 },
  curious: { body: '#f3a8bc', eye: '#fff1f4', tail: 8, bars: 2, size: .86, height: 1.3, depth: .48, cruise: .21, tempo: 6.8, foodDepth: .04 },

  // Egg fish. Each one is a palette plus a habit, so the pool can grow without
  // a new sprite: the shape is shared, the colour and the behaviour are not.
  ember: { body: '#ff9a5c', eye: '#ffe6cc', tail: 6, bars: 3, size: .92, height: 1.02, depth: .34, cruise: .27, tempo: 7.2, foodDepth: .04 },
  mint: { body: '#8ff0d0', eye: '#e8fff8', tail: 7, bars: 2, size: .8, height: .94, depth: .58, cruise: .24, tempo: 8.4, foodDepth: .04 },
  violet: { body: '#c39bff', eye: '#f3e8ff', tail: 9, bars: 3, size: 1.04, height: 1.12, depth: .44, cruise: .2, tempo: 5.4, foodDepth: .04 },
  shadow: { body: '#8a93b8', eye: '#dfe4ff', tail: 6, bars: 5, size: 1.12, height: .86, depth: .8, cruise: .17, tempo: 4.2, foodDepth: .62 },
  koi: { body: '#ffd9a0', eye: '#fff6e0', tail: 10, bars: 2, size: 1.22, height: 1.06, depth: .4, cruise: .22, tempo: 4.8, foodDepth: .04 },
  ghost: { body: '#d8f4ff', eye: '#ffffff', tail: 11, bars: 1, size: 1.1, height: 1.24, depth: .5, cruise: .18, tempo: 3.8, foodDepth: .04 },
};
const starterDepths = [.26, .59, .38, .7] as const;
const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));
const between = (low: number, high: number) => low + Math.random() * (high - low);
const TAU = Math.PI * 2;
const MAX_FLAKES = 90;
const FOOD_FLOOR = .91;
// The door and entry path share the same normalized positions as the castle art.
const CASTLE_DOOR = { x: .245, y: .83 };
const CASTLE_APPROACH = { x: .405, y: .76 };
const CASTLE_EXIT = { x: .44, y: .72 };
const settledLifetime = (flake: Flake) => flake.pellet ? 6 : 1.35;
const sizeOf = (f: Fish, width: number) => clamp(width / 150, 1.05, 2.1) * FISH_PALETTES[f.kind].size * (f.grown ? 1.2 : 1);

function drawSwimmer(ctx: CanvasRenderingContext2D, f: Swimmer, w: number, h: number, time: number, opacity: number) {
  if (opacity === 0) return;
  const p = FISH_PALETTES[f.kind];
  const unit = sizeOf(f, w);
  const beat = Math.sin(f.phase);
  const tip = beat * 1.8;
  const pitch = clamp(f.vy * f.heading, -.44, .44);
  const inspecting = f.inspectingUntil > time;
  const front = inspecting ? .8 : 1;
  const breathing = time < f.hoverUntil ? 1 + .09 * beat : 1;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.translate(f.x * w, f.y * h);
  ctx.rotate(pitch);
  ctx.scale(f.face * unit * front, unit * p.height * breathing);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.35;
  ctx.strokeStyle = ctx.shadowColor = p.body;
  ctx.shadowBlur = unit * (inspecting ? 3.9 : 2.8);
  ctx.beginPath();
  const tail = -8 - p.tail * .55;
  ctx.moveTo(tail, -2.8 + tip);
  ctx.lineTo(-8.4, beat * .6);
  ctx.lineTo(tail, 2.8 + tip);
  if (f.kind === 'curious') {
    ctx.quadraticCurveTo(tail - 3.6, tip, tail, -2.8 + tip);
  } else if (f.kind === 'school') {
    ctx.moveTo(tail, -2.8 + tip);
    ctx.lineTo(tail - 1.7, -3.8 + tip);
    ctx.moveTo(tail, 2.8 + tip);
    ctx.lineTo(tail - 1.7, 3.8 + tip);
  }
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
  if (f.kind === 'bottom') {
    ctx.moveTo(11.6, 0);
    ctx.quadraticCurveTo(14, .5, 14.8, 2.8);
  }
  ctx.stroke();
  ctx.fillStyle = p.eye;
  ctx.fillRect(7.6, -1.55, 1.4, 1.4);
  ctx.restore();
}

export function AquariumWater({ ref, fish, decor = 'sand', onBite }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<(WaterHandle & { residents: (list: readonly Fish[]) => void; refresh: () => void })>(null);
  const eat = useRef(onBite);
  const scenery = useRef<Decor>(decor);
  useEffect(() => { eat.current = onBite; }, [onBite]);
  useEffect(() => { scenery.current = decor; engine.current?.refresh(); }, [decor]);
  useImperativeHandle(ref, () => ({
    sprinkle(id, x) { engine.current?.sprinkle(id, x); },
    inspect(x, y) { engine.current?.inspect(x, y); },
  }), []);

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    if (!ctx) return;
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const flakes: Flake[] = [];
    const bubbles: Bubble[] = [];
    let fishList: Swimmer[] = [];
    let castleVisit: CastleVisit | null = null;
    let nextCastleVisit = 0;
    let w = 1, h = 1;
    let time = 0, previous = 0, frameId = 0, nextBubble = .2;
    let active = true;
    let disposed = false;
    let painted = false;

    function running() {
      // One static paint is needed after resize/residents changes in reduced
      // motion; it does not start an ambient animation loop.
      return active && (!painted || shouldRunCanvas(active, motion.matches, flakes.length > 0));
    }
    function cancelFrame() {
      if (frameId) cancelAnimationFrame(frameId);
      frameId = 0;
      previous = 0;
    }
    function schedule() {
      if (!frameId && running()) frameId = requestAnimationFrame(frame);
    }
    function bubble(x: number, y: number, small = false) {
      if (bubbles.length >= 24) return;
      bubbles.push({ x, y, age: 0, phase: between(0, TAU), radius: small ? between(1, 2) : between(1.4, 3.4), rise: between(.13, .2) });
    }

    function castleLeg(swimmer: Swimmer, phase: CastlePhase, to: Point, duration: number, opacity = 1) {
      castleVisit = { swimmer, phase, from: { x: swimmer.x, y: swimmer.y }, to, since: time, until: time + duration, opacity };
    }

    function finishCastleVisit() {
      if (!castleVisit) return;
      const swimmer = castleVisit.swimmer;
      swimmer.wanderAt = time;
      swimmer.dartAt = time + 2;
      swimmer.hoverUntil = time;
      castleVisit = null;
      nextCastleVisit = time + between(10, 16);
    }

    function moveCastleVisitor(dt: number, reduced: boolean) {
      if (reduced) {
        if (castleVisit) finishCastleVisit();
        nextCastleVisit = 0;
        return;
      }
      if (scenery.current !== 'castle') {
        finishCastleVisit();
        nextCastleVisit = 0;
        return;
      }
      if (!nextCastleVisit) nextCastleVisit = time + 1.1;
      if (castleVisit && !fishList.includes(castleVisit.swimmer)) finishCastleVisit();
      if (!castleVisit && time >= nextCastleVisit && flakes.length === 0) {
        const swimmer = fishList.find(f => f.kind === 'pearl') ?? fishList.find(f => f.kind === 'gold');
        if (swimmer && !swimmer.target) {
          const distance = Math.hypot((swimmer.x - CASTLE_APPROACH.x) * w, (swimmer.y - CASTLE_APPROACH.y) * h);
          castleLeg(swimmer, 'approach', CASTLE_APPROACH, clamp(distance / (w * .27), .55, 2.5));
        }
      }
      const visit = castleVisit;
      if (!visit) return;

      const pace = 1;
      const swimmer = visit.swimmer;
      if (visit.phase === 'hidden') {
        if (time >= visit.until) castleLeg(swimmer, 'exit', CASTLE_EXIT, 1.05 * pace, 0);
        return;
      }

      const progress = clamp((time - visit.since) / (visit.until - visit.since), 0, 1);
      const eased = progress * progress * (3 - 2 * progress);
      const dx = visit.to.x - visit.from.x;
      const dy = visit.to.y - visit.from.y;
      const rate = 6 * progress * (1 - progress) / (visit.until - visit.since);
      swimmer.x = visit.from.x + dx * eased;
      swimmer.y = visit.from.y + dy * eased;
      swimmer.vx = dx * rate;
      swimmer.vy = dy * rate;
      if (Math.abs(dx) > .01) swimmer.heading = Math.sign(dx);
      swimmer.face += (swimmer.heading - swimmer.face) * (1 - Math.exp(-9 * dt));
      swimmer.phase += dt * FISH_PALETTES[swimmer.kind].tempo * 1.35;
      if (visit.phase === 'enter') visit.opacity = clamp((1 - progress) / .48, 0, 1);
      if (visit.phase === 'exit') visit.opacity = clamp(progress / .56, 0, 1);
      if (progress < 1) return;

      if (visit.phase === 'approach') castleLeg(swimmer, 'enter', CASTLE_DOOR, .90 * pace);
      else if (visit.phase === 'enter') castleLeg(swimmer, 'hidden', CASTLE_DOOR, flakes.length ? .5 : between(2, 3), 0);
      else finishCastleVisit();
    }

    function lookAtGlass(swimmer: Swimmer, x: number, y: number) {
      const distance = Math.hypot((swimmer.x - x) * w, (swimmer.y - y) * h);
      swimmer.checkGlass = { x, y, arrivesBy: time + distance / (.42 * w) + .6 };
      swimmer.inspectAgainAt = swimmer.checkGlass.arrivesBy + .9;
      swimmer.dashUntil = time;
    }

    function patrol(swimmer: Swimmer) {
      const { depth, cruise } = FISH_PALETTES[swimmer.kind];
      const neighbor = swimmer.kind === 'school' ? fishList.reduce<Swimmer | undefined>((nearest, other) => {
        if (other === swimmer || other.kind === 'bottom' || castleVisit?.swimmer === other) return nearest;
        const distance = (fish: Swimmer) => Math.hypot(fish.x - swimmer.x, fish.y - swimmer.y);
        return !nearest || distance(other) < distance(nearest) ? other : nearest;
      }, undefined) : undefined;
      const lap = swimmer.lap++;
      swimmer.following = false;
      if (swimmer.kind === 'curious' && lap % 3 === 1 && time >= swimmer.inspectAgainAt) {
        lookAtGlass(swimmer, swimmer.x < .5 ? .62 : .37, between(.32, .63));
        return;
      }
      const side = swimmer.x < .5;
      const hiding = scenery.current === 'reeds' && !swimmer.grown && lap % 3 === 2;
      const nearStones = scenery.current === 'stones' && swimmer.kind === 'bottom';
      if (hiding) {
        swimmer.goalX = side ? .2 : .78;
        swimmer.goalY = .79;
      } else if (swimmer.kind === 'bottom') {
        swimmer.goalX = side ? between(.70, .82) : between(.18, .30);
        swimmer.goalY = nearStones
          ? (side ? between(.75, .79) : between(.81, .85))
          : between(.68, .81);
      } else if (neighbor && lap % 5 !== 4) {
        const gap = Math.max(.20, sizeOf(neighbor, w) * 24 / w);
        swimmer.goalX = clamp(neighbor.x - neighbor.heading * gap, .12, .88);
        swimmer.goalY = clamp(neighbor.y + (neighbor.y < .52 ? .14 : -.14), .24, .75);
        swimmer.following = true;
        swimmer.wanderAt = time + .55;
        return;
      } else {
        swimmer.goalX = side ? between(.69, .84) : between(.16, .31);
        swimmer.goalY = swimmer.kind === 'gold'
          ? starterDepths[lap % starterDepths.length]!
          : clamp(depth + between(-.16, .15), .18, .86);
      }
      const travel = Math.hypot((swimmer.goalX - swimmer.x) * w, (swimmer.goalY - swimmer.y) * h) / (w * cruise);
      swimmer.wanderAt = time + travel + 1.35;
      if (hiding) swimmer.dartAt = Math.max(swimmer.dartAt, swimmer.wanderAt);
    }

    function frame(now: number) {
      frameId = 0;
      if (disposed || !running()) { previous = 0; return; }
      const dt = previous ? clamp((now - previous) / 1000, 0, .05) : .016;
      previous = now;
      time += dt;
      painted = true;
      const reduced = motion.matches;
      ctx!.clearRect(0, 0, w, h);

      for (let i = flakes.length - 1; i >= 0; i--) {
        const flake = flakes[i]!;
        flake.age += dt;
        flake.vx *= Math.exp(-dt * 2.2);
        if (flake.y < FOOD_FLOOR) {
          const current = reduced ? 0 : Math.sin(flake.phase + flake.age * 2.4) * flake.drift;
          flake.x = clamp(flake.x + (flake.vx + current) * dt, .045, .955);
          flake.y = Math.min(FOOD_FLOOR, flake.y + (flake.fall + .36 * Math.exp(-flake.age * 5)) * dt);
        } else {
          flake.bottom += dt;
          if (flake.bottom > settledLifetime(flake)) flakes.splice(i, 1);
        }
      }

      moveCastleVisitor(dt, reduced);
      for (const swimmer of fishList) {
        if (castleVisit?.swimmer === swimmer) continue;
        const species = FISH_PALETTES[swimmer.kind];
        const mouth = 11.8 * sizeOf(swimmer, w);
        if (swimmer.target && !flakes.includes(swimmer.target)) swimmer.target = undefined;

        const bottomFeeder = swimmer.kind === 'bottom';
        const choosing = !swimmer.target && time >= swimmer.hungryAt;
        if (choosing || (bottomFeeder && swimmer.target && !swimmer.target.pellet)) {
          let best = Infinity;
          let target = swimmer.target;
          for (const f of flakes) {
            const reachable = f.pellet
              ? bottomFeeder && f.y === FOOD_FLOOR
              : choosing && f.y >= species.foodDepth && f.bottom <= .8;
            if (!reachable) continue;
            const dx = (f.x - swimmer.x) * w;
            const dy = (f.y - swimmer.y) * h;
            const occupied = fishList.some(other => other !== swimmer && other.target === f);
            const penalty = bottomFeeder && !f.pellet ? w * w + h * h : 0;
            const score = dx * dx + dy * dy + (occupied ? w * w : 0) + penalty;
            if (score < best) { best = score; target = f; }
          }
          if (target && target !== swimmer.target) {
            swimmer.target = target;
            swimmer.checkGlass = undefined;
            swimmer.inspectingUntil = 0;
            swimmer.turnUntil = time + (swimmer.kind === 'school' ? .09 : .16);
            swimmer.dashUntil = swimmer.turnUntil + .54;
            swimmer.hoverUntil = 0;
          }
        }

        const food = swimmer.target;
        const point = reduced ? undefined : swimmer.checkGlass;
        const coasting = !reduced && !food && time < swimmer.glideUntil;
        if (food) {
          const delta = (food.x - swimmer.x) * w;
          // Keep the mouth facing food as the fish brakes. Flipping to match
          // its reverse velocity would move the mouth away on every correction.
          if (Math.abs(delta) > mouth * 1.36 || food.x < mouth / w || food.x > 1 - mouth / w) {
            swimmer.heading = Math.sign(delta) || swimmer.heading;
          }
          const pitch = clamp(swimmer.vy * swimmer.heading, -.44, .44);
          swimmer.goalX = food.x - Math.cos(pitch) * swimmer.heading * mouth / w;
          swimmer.goalY = food.y - Math.sin(pitch) * swimmer.heading * mouth / h;
        } else if (point) {
          swimmer.goalX = point.x;
          swimmer.goalY = point.y;
          if (Math.hypot((swimmer.x - point.x) * w, (swimmer.y - point.y) * h) < 7) {
            swimmer.checkGlass = undefined;
            swimmer.inspectingUntil = time + .9;
            swimmer.hoverUntil = swimmer.inspectingUntil;
            swimmer.wanderAt = swimmer.hoverUntil;
          } else if (time >= point.arrivesBy) {
            swimmer.checkGlass = undefined;
            swimmer.wanderAt = time;
          }
        } else if (reduced) {
          // No ambient wandering under reduced motion. A target above still
          // makes the fish swim to food, so feeding remains fully functional.
          swimmer.goalX = swimmer.x;
          swimmer.goalY = swimmer.y;
        } else if (coasting || time < swimmer.dashUntil) {
          // Hold direction during the impulse and let momentum carry it at the end.
        } else if (time < swimmer.hoverUntil) {
          swimmer.goalX = swimmer.x + Math.sin(time * .7 + swimmer.phase) * .004;
          swimmer.goalY = swimmer.y + Math.cos(time * .55 + swimmer.phase) * .003;
        } else if (!reduced && time >= swimmer.dartAt && swimmer.kind !== 'bottom') {
          swimmer.goalX = swimmer.x < .5 ? between(.58, .84) : between(.16, .42);
          swimmer.goalY = clamp(species.depth + between(-.1, .1), .16, .79);
          swimmer.dashUntil = time + .39;
          swimmer.glideUntil = swimmer.dashUntil + .28;
          swimmer.dartAt = time + between(4, 9);
          swimmer.wanderAt = swimmer.glideUntil;
        } else if (time >= swimmer.wanderAt) {
          patrol(swimmer);
        } else if (!swimmer.following && Math.hypot(
          (swimmer.goalX - swimmer.x) * w, (swimmer.goalY - swimmer.y) * h,
        ) < 6) {
          const hiding = scenery.current === 'reeds' && !swimmer.grown && swimmer.goalY > .76;
          swimmer.hoverUntil = time + (hiding ? between(.55, .9) : between(.22, .48));
          swimmer.wanderAt = swimmer.hoverUntil;
        }

        const aimX = (swimmer.goalX - swimmer.x) * w;
        const aimY = (swimmer.goalY - swimmer.y) * h;
        const distance = Math.max(1, Math.hypot(aimX, aimY));
        const darting = !reduced && time < swimmer.dashUntil;
        const glide = coasting && !darting;
        const turning = !!food && time < swimmer.turnUntil;
        const chaseSpeed = swimmer.kind === 'school' ? 1 : .81;
        const speedLimit = food ? (darting ? chaseSpeed : .52) : point ? .5 : darting ? .62 : species.cruise;
        const speed = turning || glide ? 0 : Math.min(distance * (food ? 5.9 : 2.3), w * speedLimit);
        const turn = 1 - Math.exp(-dt * (turning ? 14 : glide ? 3 : food ? 10 : darting ? 7 : 2.8));
        swimmer.vx += (aimX / distance * speed / w - swimmer.vx) * turn;
        swimmer.vy += (aimY / distance * speed / h - swimmer.vy) * turn;

        // --- Keep a little personal space: fish do not swim through each other.
        for (const other of fishList) {
          if (other === swimmer || (castleVisit?.swimmer === other && castleVisit.opacity === 0)) continue;
          const dx = (other.x - swimmer.x) * w;
          const dy = (other.y - swimmer.y) * h;
          const gap = Math.hypot(dx, dy);
          const personal = mouth + 12 * sizeOf(other, w);
          if (gap > 0.01 && gap < personal) {
            const push = (1 - gap / personal) * (food ? .65 : 1.4);
            swimmer.vx -= (dx / gap) * push * dt;
            swimmer.vy -= (dy / gap) * push * dt;
          }
        }

        if (!food && Math.abs(swimmer.vx) > .012) swimmer.heading = Math.sign(swimmer.vx);
        swimmer.face += (swimmer.heading - swimmer.face) * (1 - Math.exp(-9 * dt));
        swimmer.x = clamp(swimmer.x + swimmer.vx * dt, mouth / w, 1 - mouth / w);
        swimmer.y = clamp(swimmer.y + swimmer.vy * dt, .05, .91);

        // --- Tail beat follows effort: idle is slow, a dart is a flick.
        const effort = Math.hypot(swimmer.vx, swimmer.vy) / species.cruise;
        const tailTempo = .55 + Math.min(2.6, effort) * 1.5;
        swimmer.phase += dt * species.tempo * tailTempo;

        if (food) {
          const pitch = clamp(swimmer.vy * swimmer.heading, -.44, .44);
          const noseX = swimmer.x * w + Math.cos(pitch) * mouth * swimmer.face;
          const noseY = swimmer.y * h + Math.sin(pitch) * mouth * swimmer.face;
          if (!turning && Math.hypot(food.x * w - noseX, food.y * h - noseY) < Math.max(3.1, mouth * .34)) {
            const index = flakes.indexOf(food);
            if (index >= 0) {
              flakes.splice(index, 1);
              if (!reduced) bubble(food.x, food.y, true);
              swimmer.dashUntil = time;
              swimmer.glideUntil = time + .23;
              swimmer.hungryAt = swimmer.glideUntil + between(.06, .18);
              swimmer.wanderAt = swimmer.hungryAt;
              eat.current(food.batch, food.pellet);
            }
            swimmer.target = undefined;
          }
        }
      }

      // Bubbles come from the fish and from the plants on the gravel, so the
      // tank is alive even when every fish happens to be hovering.
      if (!reduced && time >= nextBubble) {
        const source = fishList.length ? fishList[Math.floor(Math.random() * fishList.length)] : undefined;
        if (source && (castleVisit?.swimmer !== source || castleVisit.opacity > 0) && Math.random() < .62) {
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
      for (const swimmer of fishList) {
        drawSwimmer(ctx!, swimmer, w, h, time, castleVisit?.swimmer === swimmer ? castleVisit.opacity : 1);
      }

      for (const f of flakes) {
        if (!reduced && f.ripple && f.age > .07 && f.age < .4) {
          const progress = (f.age - .07) / .33;
          ctx!.globalAlpha = .38 * (1 - progress);
          ctx!.strokeStyle = '#a6f9f4';
          ctx!.lineWidth = .8;
          ctx!.beginPath();
          ctx!.ellipse(f.x * w, .026 * h, 2 + progress * 9, 1 + progress * 1.4, 0, 0, TAU);
          ctx!.stroke();
        }
        ctx!.globalAlpha = clamp((settledLifetime(f) - f.bottom) / 1.35, 0, 1);
        ctx!.save();
        ctx!.translate(f.x * w, f.y * h);
        if (f.pellet) {
          ctx!.fillStyle = '#c17c50';
          ctx!.fillRect(-f.size / 2, -f.size / 3, f.size, f.size * .66);
          ctx!.fillStyle = '#e8ad6b';
          ctx!.fillRect(-f.size / 2, -f.size / 3, f.size * .75, 1);
        } else {
          ctx!.fillStyle = Math.sin(f.phase) < 0 ? '#ffbe57' : '#ffdd80';
          ctx!.rotate(f.phase + (reduced ? 0 : f.age * f.drift * 85));
          ctx!.fillRect(-f.size / 2, -f.size / 2, f.size, f.size * .73);
        }
        ctx!.restore();
      }
      ctx!.globalAlpha = 1;
      // Reduced motion leaves a still, usable tank. Only functional food
      // animation runs; ambient fish, bubbles and castle visits stay frozen.
      if (running()) schedule();
      else previous = 0;
    }

    function size() {
      // CSS zoom is a camera move, not a change in the tank's dimensions.
      w = Math.max(1, el!.clientWidth);
      h = Math.max(1, el!.clientHeight);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      el!.width = Math.round(w * dpr); el!.height = Math.round(h * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
      painted = false;
      schedule();
    }
    function activityChanged(isActive: boolean) {
      active = isActive;
      if (!active) cancelFrame();
      previous = 0;
      schedule();
    }
    engine.current = {
      refresh: schedule,
      residents(list) {
        fishList = list.map((f, i) => {
          const previousFish = fishList.find(s => s.id === f.id);
          const depth = FISH_PALETTES[f.kind].depth;
          const x = .34 + (i % 3) * .17;
          const heading = x < .6 ? 1 : -1;
          return previousFish ? Object.assign(previousFish, f) : {
            ...f, x, y: depth, vx: 0, vy: 0, face: heading, heading,
            phase: i * 2.2, goalX: x + heading * .24,
            goalY: f.kind === 'bottom' ? .82 : clamp(depth + .12, .2, .8),
            wanderAt: time + 2.1, hungryAt: 0, lap: i, following: false,
            dartAt: time + 2.4 + i * .95 + Math.random(),
            dashUntil: 0, turnUntil: 0, glideUntil: 0, hoverUntil: 0,
            inspectingUntil: 0, inspectAgainAt: 0,
          };
        });
        painted = false;
        schedule();
      },
      inspect(x, y) {
        if (!Number.isFinite(x) || !Number.isFinite(y) || !active || motion.matches) return;
        const swimmer = fishList.find(item => item.kind === 'curious' && !item.target
          && !item.checkGlass && time >= item.inspectAgainAt && time >= item.inspectingUntil);
        if (!swimmer) return;
        lookAtGlass(swimmer, clamp(x, .14, .86), clamp(y, .12, .86));
        schedule();
      },
      sprinkle(id, x) {
        if (!active || !Number.isFinite(x)) return;
        const hasBottomFeeder = fishList.some(f => f.kind === 'bottom');
        const count = Math.min(MAX_FLAKES - flakes.length, (Math.random() < .35 ? 2 : 3) + Number(hasBottomFeeder));
        if (count && castleVisit?.phase === 'approach') finishCastleVisit();
        if (count && castleVisit?.phase === 'hidden') castleVisit.until = Math.min(castleVisit.until, time + .55);
        for (let i = 0; i < count; i++) {
          const pellet = hasBottomFeeder && i === count - 1;
          flakes.push({ batch: id, x: clamp(x + between(-.018, .018), .06, .94), y: between(-.034, .01),
            vx: pellet ? between(-.024, .024) : between(-.17, .17),
            fall: pellet ? .57 : between(.065, .125), phase: between(0, TAU),
            drift: pellet || i === 0 ? .002 : between(.013, .05),
            size: (pellet ? 5.2 : between(2.2, 3.9)) * clamp(w / 250, .86, 1.35),
            age: 0, bottom: 0, ripple: i === 0, pellet });
        }
        schedule();
      },
    };
    const observer = new ResizeObserver(size);
    observer.observe(el);
    size();
    const stopActivity = onAppActivityChange(activityChanged);
    function preferenceChanged() {
      if (motion.matches) {
        for (const swimmer of fishList) swimmer.checkGlass = undefined;
        bubbles.length = 0;
        painted = false;
        cancelFrame();
      }
      schedule();
    }
    motion.addEventListener('change', preferenceChanged);
    return () => {
      disposed = true;
      stopActivity();
      engine.current = null;
      cancelFrame();
      observer.disconnect();
      motion.removeEventListener('change', preferenceChanged);
    };
  }, []);
  useEffect(() => { engine.current?.residents(fish); }, [fish]);

  return <canvas ref={canvas} className="pluk-water" aria-hidden="true"
    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />;
}
