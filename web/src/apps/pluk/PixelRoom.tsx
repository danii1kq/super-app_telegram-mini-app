import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import roomArt from './room-city.webp';
import './rain.css';

const ROOM_ASPECT = 992 / 1586;
const TABLE_SURFACE = .726;
const AQUARIUM = { left: .20, right: .73, top: .515 };
const LAMP = { x: .90, y: .267 };
const RAIN_STREAKS = Array.from({ length: 34 }, (_, index) => {
  const distant = index % 3 === 0;
  const seconds = distant ? 1.3 + (index % 5) * .09 : .75 + (index % 5) * .08;
  return {
    distant,
    style: {
      left: (index * 2.93 + (index % 4) * .68) + '%',
      '--streak-duration': seconds + 's',
      '--streak-delay': -seconds * ((index * .381) % 1) + 's',
    } as CSSProperties,
  };
});
const WINDOW_BEADS = [20, 55, 87];

function positionRoom(stage: HTMLElement) {
  const width = stage.clientWidth;
  const height = stage.clientHeight;
  if (!width || !height) return;

  const artworkWidth = Math.min(width, height * ROOM_ASPECT);
  const artworkLeft = (width - artworkWidth) / 2;
  const toPercentX = (x: number) => ((artworkLeft + x * artworkWidth) / width * 100).toFixed(3) + '%';
  const toPercentY = (y: number) => (y * 100).toFixed(3) + '%';
  const { style } = stage;

  // Keep the glass, food packet, and light anchored to the same tabletop artwork.
  style.setProperty('--room-left', toPercentX(0));
  style.setProperty('--room-width', (artworkWidth / width * 100).toFixed(3) + '%');
  style.setProperty('--desk-y', toPercentY(TABLE_SURFACE));
  style.setProperty('--desk-line', toPercentY(1 - TABLE_SURFACE));
  style.setProperty('--tank-left', toPercentX(AQUARIUM.left));
  style.setProperty('--tank-width', ((AQUARIUM.right - AQUARIUM.left) * artworkWidth / width * 100).toFixed(3) + '%');
  style.setProperty('--tank-top', toPercentY(AQUARIUM.top));
  style.setProperty('--tank-height', toPercentY(TABLE_SURFACE - AQUARIUM.top));
  style.setProperty('--lamp-left', toPercentX(LAMP.x));
  style.setProperty('--lamp-top', toPercentY(LAMP.y));
  style.setProperty('--lamp-size', (artworkWidth * .27).toFixed(1) + 'px');
  style.setProperty('--rain-travel', (height * .358 + 24).toFixed(1) + 'px');
}

export function PixelRoom({ day }: { day: boolean }) {
  const room = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const stage = room.current?.parentElement;
    if (!stage) return;

    positionRoom(stage);
    const observer = new ResizeObserver(() => positionRoom(stage));
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={room} className="pluk-room" data-day={day} aria-hidden="true"
      style={{ '--pluk-room-art': 'url("' + roomArt + '")' } as CSSProperties}>
      <div className="pluk-room-frame">
        <img className="pluk-room-art" src={roomArt} alt="" draggable={false} fetchPriority="high" />
        <div className="pluk-window-rain">
          {RAIN_STREAKS.map(({ distant, style }, index) =>
            <i key={index} className={distant ? 'pluk-rain-distant' : 'pluk-rain-near'} style={style} />
          )}
          {WINDOW_BEADS.map(left =>
            <i key={'bead-' + left} className="pluk-rain-bead" style={{ left: left + '%' }} />
          )}
        </div>
      </div>
    </div>
  );
}
