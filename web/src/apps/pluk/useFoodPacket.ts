import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type { WaterHandle } from './AquariumWater';

/**
 * Feeding.
 *
 * The packet is a gesture, not a button: you hold it and drag it along the glass,
 * and food falls where you point. The first version poured a continuous stream
 * for as long as the finger was down, which had two problems: it buried the tank
 * in flakes within two seconds, and only the first portion counted, so the rest
 * of the stream was decoration.
 *
 * A pour is now a measured portion: one pinch every PINCH_MS while the packet is
 * held, up to PORTION pinches per gesture. Each pinch is its own id, so every one
 * of them can be eaten and counted. Lifting the finger ends the pour; holding
 * still keeps it going, which is what a person expects from a shaker.
 */
const PINCH_MS = 260;
const PORTION = 5;
/** How long the packet stays empty before it refills itself. */
const REFILL_MS = 2600;

export function useFoodPacket(onPour: (id: number) => void) {
  const tank = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const water = useRef<WaterHandle>(null);
  const serial = useRef(0);
  const aim = useRef(.55);
  const owner = useRef<number | 'key' | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const pinches = useRef(0);
  const [pouring, setPouring] = useState(false);
  const [left, setLeft] = useState(PORTION);

  /**
   * End the gesture without refilling the packet.
   *
   * The portion is spent, not reset: refilling on release is what made the
   * counter flicker back to five between pinches. The refill happens on a timer
   * after the packet is empty, so a portion is a real limit you can see.
   */
  const stop = useCallback(() => {
    owner.current = null;
    window.clearInterval(timer.current);
    timer.current = undefined;
    setPouring(false);
  }, []);

  /** Refill after a pause, so the packet is never permanently empty. */
  const refill = useCallback(() => {
    pinches.current = 0;
    setLeft(PORTION);
  }, []);

  // A packet left empty refills on its own, so the game never dead-ends.
  useEffect(() => {
    if (left > 0) return;
    const id = window.setTimeout(refill, REFILL_MS);
    return () => window.clearTimeout(id);
  }, [left, refill]);

  useEffect(() => {
    const onVisibility = () => { if (document.hidden) stop(); };
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer.current);
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [stop]);

  function position(clientX?: number) {
    const glass = tank.current?.getBoundingClientRect();
    const room = scene.current?.getBoundingClientRect();
    if (!glass?.width || !room || !scene.current) return;
    const relative = clientX === undefined ? .57 : (clientX - glass.left) / glass.width;
    aim.current = Math.max(.06, Math.min(.94, relative));
    scene.current.style.setProperty('--pour-x', (glass.left - room.left + glass.width * aim.current) + 'px');
    scene.current.style.setProperty('--pour-y', (glass.top - room.top + 1) + 'px');
  }

  /** One pinch: a new id, so this portion can be eaten and counted on its own. */
  function pinch() {
    if (pinches.current >= PORTION) {
      // The packet is empty: stop pouring and start the refill.
      window.clearInterval(timer.current);
      timer.current = undefined;
      owner.current = null;
      setPouring(false);
      window.setTimeout(refill, REFILL_MS);
      return;
    }
    const id = ++serial.current;
    onPour(id);
    water.current?.sprinkle(id, aim.current);
    pinches.current += 1;
    setLeft(PORTION - pinches.current);
  }

  function start(source: number | 'key', clientX?: number) {
    if (owner.current !== null) return;
    owner.current = source;
    position(clientX);
    setPouring(true);
    pinch();
    timer.current = window.setInterval(pinch, PINCH_MS);
  }

  function release(event: PointerEvent<HTMLButtonElement>) {
    if (event.pointerId === owner.current) stop();
  }

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || owner.current !== null) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      start(event.pointerId, event.currentTarget.dataset.aim === 'water' ? event.clientX : undefined);
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      if (owner.current === event.pointerId) position(event.clientX);
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onContextMenu(event: MouseEvent<HTMLButtonElement>) { event.preventDefault(); },
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.key === 'Escape') { stop(); return; }
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (!event.repeat) start('key');
    },
    onKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      if (owner.current === 'key') stop();
    },
    onBlur() { if (owner.current === 'key') stop(); },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      // Assistive technology can activate a button without pointer or key events.
      if (event.detail === 0 && owner.current === null) {
        start('key');
        stop();
      }
    },
  };

  return { scene, tank, water, pouring, left, portion: PORTION, handlers };
}
