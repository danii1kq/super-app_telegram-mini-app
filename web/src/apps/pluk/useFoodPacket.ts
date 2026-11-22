import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';
import type { WaterHandle } from './AquariumWater';

export function useFoodPacket(onPour: (id: number) => void) {
  const tank = useRef<HTMLDivElement>(null);
  const scene = useRef<HTMLDivElement>(null);
  const water = useRef<WaterHandle>(null);
  const serial = useRef(0);
  const aim = useRef(.55);
  const owner = useRef<number | 'key' | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [pouring, setPouring] = useState(false);

  const stop = useCallback(() => {
    owner.current = null;
    window.clearInterval(timer.current);
    timer.current = undefined;
    setPouring(false);
  }, []);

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

  function start(source: number | 'key', clientX?: number) {
    if (owner.current !== null) return;
    owner.current = source;
    position(clientX);
    const id = ++serial.current;
    onPour(id);
    setPouring(true);
    const scatter = () => water.current?.sprinkle(id, aim.current);
    scatter();
    timer.current = window.setInterval(scatter, 145);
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
  return { scene, tank, water, pouring, handlers };
}
