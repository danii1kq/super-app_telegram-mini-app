import { useRef, useState, type PointerEvent } from 'react';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { ArtImage, Dialog } from './components';
import type { Picture } from './model';

const initial = { scale: 1, x: 0, y: 0 };
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function ArtworkViewer({ picture, title, close }: { picture: Picture; title: string; close: () => void }) {
  const t = useT();
  const viewport = useRef<HTMLDivElement>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const [view, setView] = useState(initial);

  function adjust(factor: number, dx = 0, dy = 0) {
    const box = viewport.current?.getBoundingClientRect();
    if (!box) return;
    const fit = Math.min(box.width / picture.width, box.height / picture.height);
    setView(previous => {
      const scale = Math.min(4, Math.max(1, previous.scale * factor));
      const maxX = Math.max(0, (picture.width * fit * scale - box.width) / 2);
      const maxY = Math.max(0, (picture.height * fit * scale - box.height) / 2);
      return {
        scale,
        x: Math.max(-maxX, Math.min(maxX, previous.x + dx)),
        y: Math.max(-maxY, Math.min(maxY, previous.y + dy)),
      };
    });
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const points = touches.current;
    const previous = points.get(event.pointerId);
    if (!previous) return;
    const next = { x: event.clientX, y: event.clientY };
    points.set(event.pointerId, next);
    const other = Array.from(points).find(([id]) => id !== event.pointerId)?.[1];
    if (other) {
      adjust(distance(next, other) / Math.max(1, distance(previous, other)), (next.x - previous.x) / 2, (next.y - previous.y) / 2);
    } else {
      adjust(1, next.x - previous.x, next.y - previous.y);
    }
  }

  return <Dialog title={title} onClose={close} fullscreen>
    <div ref={viewport} className="art-full-image" onPointerDown={event => {
      if (event.button !== 0 || touches.current.size >= 2 || (event.target as Element).closest('button')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }} onPointerMove={move} onLostPointerCapture={event => { touches.current.delete(event.pointerId); }}>
      <div className="art-full-frame" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}>
        <ArtImage id={picture.id} alt={title} full />
      </div>
    </div>
    <div className="art-zoom-controls">
      <button type="button" className="art-icon" disabled={view.scale <= 1} aria-label={t('artZoomOut')} onClick={() => adjust(1 / 1.5)}><Icon name="remove" /></button>
      <button type="button" className="art-button art-secondary" aria-label={t('artZoomReset')} onClick={() => setView(initial)}>{Math.round(view.scale * 100)}%</button>
      <button type="button" className="art-icon" disabled={view.scale >= 4} aria-label={t('artZoomIn')} onClick={() => adjust(1.5)}><Icon name="add" /></button>
    </div>
  </Dialog>;
}
