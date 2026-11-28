import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { useT } from '@/shared/i18n';
import { Icon } from '@/shared/ui';
import { ArtImage, Dialog } from './components';
import { comparisonPair, comparisonPosition } from './comparison';
import { useArtLabels } from './labels';
import type { Picture } from './model';

const initial = { scale: 1, x: 0, y: 0 };
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

export function ArtworkViewer({ picture, pictures, title, close }: { picture: Picture; pictures?: Picture[]; title: string; close: () => void }) {
  const t = useT();
  const local = useArtLabels();
  const viewport = useRef<HTMLDivElement>(null);
  const touches = useRef(new Map<number, { x: number; y: number }>());
  const comparing = useRef(false);
  const [view, setView] = useState(initial);
  const [processId, setProcessId] = useState<string>();
  const [position, setPosition] = useState(50);
  const pair = pictures ? comparisonPair(pictures, processId) : null;
  const comparedPicture = pair?.process;
  const comparisonPicture = comparedPicture ?? picture;
  const comparisonKey = pair ? `${pair.final.id}:${comparedPicture?.id}` : '';
  const transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;

  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element || !pair) return;
    const fit = () => {
      const box = element.getBoundingClientRect();
      const scale = Math.min(box.width / comparisonPicture.width, box.height / comparisonPicture.height);
      element.style.setProperty('--comparison-width', `${comparisonPicture.width * scale}px`);
      element.style.setProperty('--comparison-height', `${comparisonPicture.height * scale}px`);
    };
    fit();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [comparisonKey, comparisonPicture]);

  function adjust(factor: number, dx = 0, dy = 0) {
    const box = viewport.current?.getBoundingClientRect();
    if (!box) return;
    // Both layers use the process picture's box so the divider never reveals a
    // differently fitted final image. The shared transform applies to both.
    const fit = Math.min(box.width / comparisonPicture.width, box.height / comparisonPicture.height);
    setView(previous => {
      const scale = Math.min(4, Math.max(1, previous.scale * factor));
      const maxX = Math.max(0, (comparisonPicture.width * fit * scale - box.width) / 2);
      const maxY = Math.max(0, (comparisonPicture.height * fit * scale - box.height) / 2);
      return {
        scale,
        x: Math.max(-maxX, Math.min(maxX, previous.x + dx)),
        y: Math.max(-maxY, Math.min(maxY, previous.y + dy)),
      };
    });
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const points = touches.current;
    if (comparing.current) return;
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

  return <Dialog title={pair ? local('comparisonTitle') : title} onClose={close} fullscreen>
    {pair && comparedPicture && <>
      <div className="art-compare-stage-picker">
        <label>{local('processStage')}
          <select value={comparedPicture.id} onChange={event => { setProcessId(event.target.value); setView(initial); }}>
            {pair.stages.map((stage, index) => <option key={stage.id} value={stage.id}>{t('artProcess')} {index + 1}</option>)}
          </select>
        </label>
      </div>
      <div className="art-compare-range">
        <label htmlFor="art-comparison-position">{local('comparisonPosition')}</label>
        <input id="art-comparison-position" type="range" min="0" max="100" step="1" value={position}
          aria-label={local('comparisonPosition')} aria-valuetext={`${position}%`}
          onPointerDown={event => event.stopPropagation()}
          onChange={event => setPosition(comparisonPosition(Number(event.target.value)))} />
      </div>
    </>}
    <div ref={viewport} className={`art-full-image${pair ? ' art-comparison-viewport' : ''}`} onPointerDown={event => {
      if (event.button !== 0 || touches.current.size >= 2 || (event.target as Element).closest('button,input,select,label')) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      touches.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }} onPointerMove={move} onLostPointerCapture={event => { touches.current.delete(event.pointerId); }}
      onPointerDownCapture={() => { comparing.current = true; }}
      onPointerUpCapture={() => { comparing.current = false; }}
      onPointerCancelCapture={() => { comparing.current = false; }}
      onLostPointerCaptureCapture={() => { comparing.current = false; }}>
      {pair && comparedPicture ? <>
        <div className="art-full-frame art-comparison-final" style={{ transform }}>
          <div className="art-comparison-media">
            <ArtImage id={pair.final.id} alt={`${title} · ${local('finalImage')}`} full />
          </div>
        </div>
        <div className="art-comparison-process" style={{ clipPath: `inset(0 0 0 ${position}%)` }}>
          <div className="art-full-frame" style={{ transform }}>
            <div className="art-comparison-media">
              <ArtImage id={comparedPicture.id} alt={`${title} · ${local('processImage')}`} full />
            </div>
          </div>
        </div>
        <div className="art-comparison-divider" style={{ left: `${position}%` }} aria-hidden="true" />
        <span className="art-comparison-label art-comparison-label-final">{local('finalImage')}</span>
        <span className="art-comparison-label art-comparison-label-process">{local('processImage')}</span>
        <input className="art-comparison-touch-range" type="range" min="0" max="100" step="1" value={position}
          aria-label={local('comparisonPosition')} aria-valuetext={`${position}%`}
          onPointerDown={event => event.stopPropagation()}
          onChange={event => setPosition(comparisonPosition(Number(event.target.value)))} />
      </> : <div className="art-full-frame" style={{ transform }}>
        <ArtImage id={picture.id} alt={title} full />
      </div>}
    </div>
    <div className="art-zoom-controls">
      <button type="button" className="art-icon" disabled={view.scale <= 1} aria-label={t('artZoomOut')} onClick={() => adjust(1 / 1.5)}><Icon name="remove" /></button>
      <button type="button" className="art-button art-secondary" aria-label={t('artZoomReset')} onClick={() => setView(initial)}>{Math.round(view.scale * 100)}%</button>
      <button type="button" className="art-icon" disabled={view.scale >= 4} aria-label={t('artZoomIn')} onClick={() => adjust(1.5)}><Icon name="add" /></button>
    </div>
  </Dialog>;
}
