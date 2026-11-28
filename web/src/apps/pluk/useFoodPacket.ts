import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { WaterHandle } from './AquariumWater';

const PORTION = 5;
const REFILL_MS = 2600;

/**
 * How long the packet needs between shakes.
 *
 * Feeding used to be free and instant, which made coins worthless: a hundred
 * taps in ten seconds bought the whole shop. A cooldown gives time a price.
 *
 * The number is chosen against the economy, not by feel. Five shakes take
 * 5 x 1.4s, then the packet refills for 2.6s, so a full portion is about
 * 9.6 seconds and pays roughly 1.3 coins a second. The first egg lands at
 * about half a minute, the whole collection at about a quarter of an hour.
 * Without it the same collection took four minutes.
 */
const FEED_COOLDOWN = 1400;
const REST = .86;
const REST_ANGLE = -3;
const POUR_ANGLE = -24;
const SPOUT_INSET = 6;

type Point = { x: number; y: number };
type Grab = {
  id: number;
  point: Point;
  grip: Point;
  moved: boolean;
  ready: boolean;
  lastDrop: Point;
};

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

function rotate({ x, y }: Point, angle: number): Point {
  const rad = angle * Math.PI / 180;
  return { x: x * Math.cos(rad) - y * Math.sin(rad), y: x * Math.sin(rad) + y * Math.cos(rad) };
}

function layout(host: HTMLDivElement) {
  const rect = host.getBoundingClientRect();
  const width = host.clientWidth;
  const height = host.clientHeight;
  const sx = rect.width / (width || 1);
  const sy = rect.height / (height || 1);
  const vars = host.style;
  const left = width * (Number.parseFloat(vars.getPropertyValue('--room-left')) || 0) / 100;
  const span = width * (Number.parseFloat(vars.getPropertyValue('--room-width')) || 100) / 100;
  const desk = height * (Number.parseFloat(vars.getPropertyValue('--desk-y')) || 79.8) / 100;
  return {
    width, height, left, span, desk,
    local: (point: Point) => ({ x: (point.x - rect.left) / (sx || 1), y: (point.y - rect.top) / (sy || 1) }),
  };
}

export function useFoodPacket(onPour: (id: number) => void) {
  const scene = useRef<HTMLDivElement>(null);
  const tank = useRef<HTMLDivElement>(null);
  const water = useRef<WaterHandle>(null);
  const packet = useRef<HTMLButtonElement>(null);

  const serial = useRef(0);
  const pinches = useRef(0);
  const lastPour = useRef(-Infinity);
  const drag = useRef<Grab | null>(null);
  const glassTouch = useRef<{ id: number; point: Point; at: number } | null>(null);
  const frame = useRef(0);
  const refillTimer = useRef<number | undefined>(undefined);
  const pourTimer = useRef<number | undefined>(undefined);
  const notify = useRef(onPour);
  useEffect(() => { notify.current = onPour; }, [onPour]);

  const [left, setLeft] = useState(PORTION);
  const [grab, setGrab] = useState(false);
  const [pouring, setPouring] = useState(false);
  const [away, setAway] = useState(false);
  const [cooling, setCooling] = useState(false);
  const coolTimer = useRef<number | undefined>(undefined);

  const putOnDesk = useCallback(() => {
    const host = scene.current;
    if (!host) return;
    const style = host.style;
    const left = Number.parseFloat(style.getPropertyValue('--room-left')) || 0;
    const width = Number.parseFloat(style.getPropertyValue('--room-width')) || 100;
    style.setProperty('--packet-x', (left + REST * width).toFixed(3) + '%');
    style.setProperty('--packet-lift', '0px');
    style.setProperty('--packet-angle', REST_ANGLE + 'deg');
    if (packet.current) packet.current.dataset.tilted = 'false';
  }, []);

  const release = useCallback(() => {
    if (!drag.current) return;
    drag.current = null;
    window.cancelAnimationFrame(frame.current);
    setGrab(false);
    setAway(false);
    scene.current?.style.removeProperty('--packet-gap');
    putOnDesk();
  }, [putOnDesk]);

  useEffect(() => {
    const host = scene.current;
    if (!host) return;
    putOnDesk();
    const observer = new ResizeObserver(() => { if (!drag.current) putOnDesk(); });
    observer.observe(host);
    const onVisibility = () => { if (document.hidden) release(); };
    const onEnd = (event: globalThis.PointerEvent) => {
      if (drag.current?.id === event.pointerId) release();
    };
    window.addEventListener('blur', release);
    window.addEventListener('pointerup', onEnd);
    window.addEventListener('pointercancel', onEnd);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      observer.disconnect();
      window.removeEventListener('blur', release);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
      document.removeEventListener('visibilitychange', onVisibility);
      window.cancelAnimationFrame(frame.current);
      window.clearTimeout(refillTimer.current);
      window.clearTimeout(pourTimer.current);
      window.clearTimeout(coolTimer.current);
    };
  }, [putOnDesk, release]);

  function drop(aim: number): boolean {
    const engine = water.current;
    const now = performance.now();
    if (!engine || pinches.current >= PORTION || now - lastPour.current < FEED_COOLDOWN) return false;

    const id = ++serial.current;
    lastPour.current = now;
    notify.current(id);
    engine.sprinkle(id, clamp(aim, .045, .955));
    pinches.current += 1;
    setLeft(PORTION - pinches.current);
    setAway(false);
    setPouring(true);
    window.clearTimeout(pourTimer.current);
    pourTimer.current = window.setTimeout(() => setPouring(false), 200);

    // The packet is spent for a moment after each shake. The bar on the sachet
    // is driven by this same number, so the wait is visible rather than silent.
    setCooling(true);
    window.clearTimeout(coolTimer.current);
    coolTimer.current = window.setTimeout(() => setCooling(false), FEED_COOLDOWN);
    if (pinches.current === PORTION) {
      refillTimer.current = window.setTimeout(() => {
        pinches.current = 0;
        setLeft(PORTION);
      }, REFILL_MS);
    }
    return true;
  }

  function movePacket() {
    const active = drag.current;
    const host = scene.current;
    const glass = tank.current?.getBoundingClientRect();
    const sachet = packet.current;
    if (!active || !host || !glass || !sachet) return;

    const room = layout(host);
    const pointer = room.local(active.point);
    const lip = room.local({ x: glass.left, y: glass.top + glass.height * .03 });
    const right = room.local({ x: glass.right, y: glass.top }).x;
    const width = sachet.offsetWidth;
    const height = sachet.offsetHeight;
    const pose = (angle: number) => {
      const grip = rotate(active.grip, angle);
      const base = {
        x: clamp(pointer.x - grip.x, Math.max(room.left, width * .4), Math.min(room.left + room.span, room.width - width * .4)),
        y: clamp(pointer.y - grip.y, height * .88, room.desk),
      };
      const tip = rotate({ x: -width / 2 + SPOUT_INSET, y: -height + SPOUT_INSET }, angle);
      return { base, tip: { x: base.x + tip.x, y: base.y + tip.y }, angle };
    };

    const angled = pose(POUR_ANGLE);
    const over = angled.tip.x >= lip.x && angled.tip.x <= right;
    const gap = lip.y - angled.tip.y;
    const ready = over && gap >= 0 && gap <= 38;
    const current = ready ? angled : pose(REST_ANGLE);
    const style = host.style;
    style.setProperty('--packet-x', (current.base.x / room.width * 100).toFixed(3) + '%');
    style.setProperty('--packet-lift', (room.desk - current.base.y).toFixed(2) + 'px');
    style.setProperty('--packet-angle', current.angle + 'deg');
    style.setProperty('--packet-gap', Math.max(0, gap).toFixed(2) + 'px');
    sachet.dataset.tilted = String(ready);

    const distance = Math.hypot(active.point.x - active.lastDrop.x, active.point.y - active.lastDrop.y);
    if (ready && active.moved && (!active.ready || distance >= 9)) {
      if (drop((angled.tip.x - lip.x) / (right - lip.x))) active.lastDrop = active.point;
    } else if (!ready && active.moved && distance > 25) {
      setAway(true);
    }
    active.ready = ready;
    active.moved = false;
    // Reevaluate coordinates during the zoom even if the finger is stationary.
    frame.current = window.requestAnimationFrame(movePacket);
  }

  function begin(event: PointerEvent<HTMLButtonElement>) {
    const host = scene.current;
    const button = packet.current;
    if (event.button !== 0 || drag.current || !button || !host) return;
    const room = layout(host);
    const point = { x: event.clientX, y: event.clientY };
    const pointer = room.local(point);
    const rect = button.getBoundingClientRect();
    const min = room.local({ x: rect.left, y: rect.top });
    const transform = new DOMMatrixReadOnly(window.getComputedStyle(button).transform);
    const angle = Math.atan2(transform.b, transform.a) * 180 / Math.PI;
    const half = button.offsetWidth / 2;
    const height = button.offsetHeight;
    const corners = [-half, half].flatMap(x => [-height, 0].map(y => rotate({ x, y }, angle)));
    const anchor = { x: min.x - Math.min(...corners.map(p => p.x)), y: min.y - Math.min(...corners.map(p => p.y)) };

    // Capture keeps the drag alive when the finger leaves the packet, but it
    // throws if the pointer is already gone - a synthetic event, or a tap that
    // ended before this ran. The drag still works without it, so a failed
    // capture must not take the whole gesture down.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch { /* The pointer is already gone; the window listeners cover it. */ }
    drag.current = {
      id: event.pointerId,
      point,
      grip: rotate({ x: pointer.x - anchor.x, y: pointer.y - anchor.y }, -angle),
      moved: false,
      ready: false,
      lastDrop: point,
    };
    setGrab(true);
    setAway(false);
    frame.current = window.requestAnimationFrame(movePacket);
  }

  function end(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.id === event.pointerId) release();
  }

  function accessibleFeed(event: MouseEvent<HTMLButtonElement>) {
    // The native button turns keyboard and assistive activation into this click.
    if (event.detail === 0) drop(.5);
  }

  function inspectWater(event: PointerEvent<HTMLButtonElement>) {
    const glass = tank.current?.getBoundingClientRect();
    if (glass?.width && glass.height) {
      water.current?.inspect((event.clientX - glass.left) / glass.width, (event.clientY - glass.top) / glass.height);
    }
  }

  function endWaterTouch(event: PointerEvent<HTMLButtonElement>) {
    if (glassTouch.current?.id === event.pointerId) glassTouch.current = null;
  }

  const waterHandlers = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || drag.current || glassTouch.current) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch { /* A tap that already ended needs no capture. */ }
      glassTouch.current = { id: event.pointerId, point: { x: event.clientX, y: event.clientY }, at: performance.now() };
      inspectWater(event);
    },
    onPointerMove: inspectWater,
    onPointerUp(event: PointerEvent<HTMLButtonElement>) {
      const touch = glassTouch.current;
      if (touch?.id !== event.pointerId) return;
      endWaterTouch(event);
      const distance = Math.hypot(event.clientX - touch.point.x, event.clientY - touch.point.y);
      if (distance > 12 || performance.now() - touch.at > 300) return;
      const glass = tank.current?.getBoundingClientRect();
      if (glass?.width) drop((event.clientX - glass.left) / glass.width);
    },
    onPointerCancel: endWaterTouch,
    onLostPointerCapture: endWaterTouch,
    onClick: accessibleFeed,
  };

  const handlers = {
    onPointerDown: begin,
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const active = drag.current;
      if (!active || active.id !== event.pointerId) return;
      if (active.point.x !== event.clientX || active.point.y !== event.clientY) active.moved = true;
      active.point = { x: event.clientX, y: event.clientY };
    },
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: end,
    onContextMenu(event: MouseEvent<HTMLButtonElement>) { event.preventDefault(); },
    onClick: accessibleFeed,
  };

  return {
    scene, tank, water, packet, grab, pouring, away, left, cooling,
    portion: PORTION, cooldown: FEED_COOLDOWN, handlers, waterHandlers,
  };
}
