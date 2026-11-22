import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type { WaterHandle } from './AquariumWater';

/**
 * The food packet.
 *
 * It is an object on the desk, not a button. It rests on the table, you drag it
 * wherever you like, and you shake it to pour. A shaker that hangs in mid-air
 * and streams food while you hold it is a slider wearing a costume; this one
 * behaves like the thing it looks like.
 *
 * Dragging writes CSS variables straight onto the scene instead of going through
 * React state: a pointer move fires dozens of times a second, and a re-render per
 * move makes the packet lag behind the finger.
 */

/** How many pinches a full packet holds. */
const PORTION = 5;
/** How long an empty packet waits before it refills. */
const REFILL_MS = 2600;
/** A shake is this many direction changes inside SHAKE_WINDOW. */
const SHAKE_REVERSALS = 3;
const SHAKE_WINDOW = 700;
/** How far the finger must travel between reversals to count as a shake. */
const SHAKE_AMPLITUDE = 12;
/** Pause between two pours, so one shake does not empty the packet at once. */
const POUR_GAP = 220;
/** Where the packet rests: on the desk, right of the tank. */
const REST = { x: .86 };

const clamp = (v: number, low: number, high: number) => Math.min(high, Math.max(low, v));

export function useFoodPacket(onPour: (id: number) => void) {
  const scene = useRef<HTMLDivElement>(null);
  const tank = useRef<HTMLDivElement>(null);
  const water = useRef<WaterHandle>(null);
  const packet = useRef<HTMLButtonElement>(null);

  const serial = useRef(0);
  const pinches = useRef(0);
  const lastPour = useRef(-Infinity);
  const owner = useRef<number | null>(null);
  const grabOffset = useRef({ x: 0, y: 0 });
  const trail = useRef<{ x: number; t: number }[]>([]);
  const refillTimer = useRef<number | undefined>(undefined);
  const current = useRef({ x: REST.x, lift: 0 });

  const [left, setLeft] = useState(PORTION);
  const [grab, setGrab] = useState(false);
  const [pouring, setPouring] = useState(false);
  const [away, setAway] = useState(false);

  /**
   * Move the packet.
   *
   * x is a fraction of the scene width; lift is how far the packet is raised
   * above the desk, in pixels. There is no absolute y: the desk is the floor, so
   * the packet cannot be left floating in the air by a stale variable.
   */
  function place(x: number, lift = 0) {
    current.current = { x, lift };
    const el = scene.current;
    if (!el) return;
    const style = getComputedStyle(el);
    const left = parseFloat(style.getPropertyValue('--room-left')) || 0;
    const width = parseFloat(style.getPropertyValue('--room-width')) || 100;
    el.style.setProperty('--packet-x', (left + x * width).toFixed(2) + '%');
    el.style.setProperty('--packet-lift', Math.max(0, Math.round(lift)) + 'px');
  }

  // It starts life on the desk.
  useEffect(() => { place(REST.x, 0); }, []);

  /**
   * Keep the packet on the desk when the room changes shape.
   *
   * The packet's position is stored as a share of the room and written out as
   * a share of the page, because the room is a portrait painting fitted into
   * whatever screen it lands on. When the screen changes, that written value
   * no longer means the same place, so it has to be written again.
   */
  useEffect(() => {
    const host = scene.current;
    if (!host) return;
    const observer = new ResizeObserver(() => {
      place(current.current.x, current.current.lift);
    });
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  /** Release the packet wherever the pointer ended up. */
  /**
   * The room's rectangle inside the viewport, in pixels.
   *
   * The room is a portrait painting fitted into whatever screen it lands on,
   * so the desk is a narrow column in the middle of a wide screen. Everything
   * that belongs to the room is measured against that column, not against the
   * page, or the packet ends up a metre away from the tank.
   */
  function roomRect() {
    const host = scene.current;
    if (!host) return null;
    const box = host.getBoundingClientRect();
    const style = getComputedStyle(host);
    const left = parseFloat(style.getPropertyValue('--room-left')) || 0;
    const width = parseFloat(style.getPropertyValue('--room-width')) || 100;
    return {
      left: box.left + box.width * left / 100,
      width: box.width * width / 100,
      top: box.top,
      height: box.height,
    };
  }

  const release = useCallback(() => {
    if (owner.current === null) return;
    owner.current = null;
    setGrab(false);
    const rect = packet.current?.getBoundingClientRect();
    const room = roomRect();
    if (!rect || !room) return;
    const x = clamp((rect.left + rect.width / 2 - room.left) / room.width, .08, .92);
    // It always settles back onto the desk, never floating in the air.
    place(x, 0);
  }, []);

  const refill = useCallback(() => {
    pinches.current = 0;
    setLeft(PORTION);
  }, []);

  function scheduleRefill() {
    window.clearTimeout(refillTimer.current);
    refillTimer.current = window.setTimeout(refill, REFILL_MS);
  }

  useEffect(() => () => window.clearTimeout(refillTimer.current), []);

  // A finger can leave the button mid-drag; the release has to be caught on the
  // window or the packet stays stuck to the pointer.
  useEffect(() => {
    const up = () => release();
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [release]);

  /** Remember where the finger has been, for the shake detector. */
  function track(x: number) {
    const now = performance.now();
    trail.current.push({ x, t: now });
    while (trail.current.length && now - (trail.current[0]?.t ?? now) > SHAKE_WINDOW) trail.current.shift();
  }

  /**
   * Has the finger changed direction enough times to be a shake?
   *
   * Counting raw direction changes would fire on every tremor, so a reversal
   * only counts once the finger has travelled SHAKE_AMPLITUDE away from the last
   * turning point. Three of those inside the window is a deliberate shake.
   */
  function shaken() {
    const points = trail.current;
    const first = points[0];
    if (!first || points.length < 4) return false;
    let reversals = 0;
    let dir = 0;
    let extreme = first.x;
    for (const point of points) {
      if (dir === 0) { dir = Math.sign(point.x - extreme); extreme = point.x; continue; }
      if (Math.sign(point.x - extreme) === dir) { extreme = point.x; continue; }
      if (Math.abs(point.x - extreme) >= SHAKE_AMPLITUDE) {
        reversals += 1;
        dir = -dir;
        extreme = point.x;
      }
    }
    if (reversals < SHAKE_REVERSALS) return false;
    trail.current = [];
    return true;
  }

  /**
   * Drop one pinch at a point in the tank.
   *
   * `aim` is a fraction of the tank width, so both gestures share one path: a
   * tap on the water, and a shake of the packet over the rim.
   */
  function drop(aim: number) {
    if (pinches.current >= PORTION) return;
    const now = performance.now();
    if (now - lastPour.current < POUR_GAP) return;

    lastPour.current = now;
    const id = ++serial.current;
    onPour(id);
    water.current?.sprinkle(id, clamp(aim, .06, .94));
    pinches.current += 1;
    setLeft(PORTION - pinches.current);
    setAway(false);
    setPouring(true);
    window.setTimeout(() => setPouring(false), 200);
    if (pinches.current >= PORTION) scheduleRefill();
  }

  /** Pour from the packet's own position, if it is over the tank. */
  function pour(x: number, lift: number) {
    const glass = tank.current?.getBoundingClientRect();
    const room = roomRect();
    if (!glass || !room) return;

    // Food only goes in the tank: shaking the packet over the desk is a shake
    // with nothing under it, and the game says so instead of doing nothing.
    const packetX = room.left + x * room.width;
    const overTank = packetX > glass.left - 14 && packetX < glass.right + 14 && lift > 8;
    if (!overTank) { setAway(true); return; }

    drop((packetX - glass.left) / glass.width);
  }

  /**
   * Tap the water to feed.
   *
   * The simplest gesture there is: point at the tank and tap. It pours where the
   * finger landed, which is what a person expects from a fish tank game.
   */
  function tapWater(clientX: number) {
    const glass = tank.current?.getBoundingClientRect();
    if (!glass?.width) return;
    drop((clientX - glass.left) / glass.width);
  }

  function begin(event: PointerEvent<HTMLButtonElement>) {
    const rect = packet.current?.getBoundingClientRect();
    if (!rect) return;
    grabOffset.current = {
      x: event.clientX - (rect.left + rect.width / 2),
      y: event.clientY - (rect.top + rect.height / 2),
    };
    owner.current = event.pointerId;
    trail.current = [];
    setGrab(true);
    setAway(false);
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    if (owner.current !== event.pointerId) return;
    const room = roomRect();
    if (!room) return;
    const x = clamp((event.clientX - grabOffset.current.x - room.left) / room.width, .08, .92);
    // The packet may be lifted from the desk right up to the top of the tank,
    // so it can be held above the water instead of only at the rim.
    const deskY = room.top + room.height * .798;
    const topY = room.top + room.height * .40;
    const pointerY = event.clientY - grabOffset.current.y;
    const lift = clamp(deskY - pointerY, 0, deskY - topY);
    place(x, lift);
    track(event.clientX);
    if (shaken()) pour(x, lift);
  }

  /** Handlers for the water surface: a tap pours, a drag aims. */
  const waterHandlers = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0) return;
      tapWater(event.clientX);
    },
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      const glass = tank.current?.getBoundingClientRect();
      if (glass) drop(.5);
    },
  };

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || owner.current !== null) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      begin(event);
    },
    onPointerMove: move,
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onContextMenu(event: MouseEvent<HTMLButtonElement>) { event.preventDefault(); },
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat) pour(current.current.x, current.current.lift);
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      // Assistive technology activates a button without pointer or key events;
      // that counts as one shake so the game stays playable without a drag.
      if (event.detail === 0) pour(current.current.x, current.current.lift);
    },
  };

  return { scene, tank, water, packet, grab, pouring, away, left, portion: PORTION, handlers, waterHandlers };
}
