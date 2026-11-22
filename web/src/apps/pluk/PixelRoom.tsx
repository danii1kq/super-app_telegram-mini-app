import { useEffect, useRef } from 'react';

const WIDTH = 256;
const HEIGHT = 232;
const DESK_Y = 123;

type Point = readonly [number, number];
type Tint = readonly [number, number, number];

function drawRoom(ctx: CanvasRenderingContext2D, day: boolean) {
  const pixels = ctx.createImageData(WIDTH, HEIGHT);
  const wall: Tint = day ? [137, 140, 126] : [74, 80, 77];
  const timber: Tint = day ? [150, 108, 77] : [104, 77, 61];
  const mat: Tint = day ? [76, 95, 88] : [52, 66, 64];
  for (let y = 0; y < HEIGHT; y++) {
    const depth = (y - 136) / 84;
    const scale = .54 + Math.max(0, depth) * .89;
    for (let x = 0; x < WIDTH; x++) {
      const grain = ((x * 1039 + y * 823) ^ (x * y * 839)) & 31;
      const roomLight = 1 - Math.min(1, Math.hypot((x - 20) / 247, (y - 41) / 198));
      const table = y >= DESK_Y;
      const onMat = depth >= 0 && depth <= 1 && Math.abs(x - 128) < 102 + 52 * depth;
      const base = onMat ? mat : table ? timber : wall;
      const warmth = (day ? 27 : 30) * roomLight;
      let detail = grain % 4 - 1;
      if (onMat) {
        // Project the square grid onto the desk, converging away from the viewer.
        const gridX = (x - 128) / scale + 800;
        const gridY = 150 - 77 / scale;
        const line = gridX % 16 < .85 / scale || gridY % 16 < 1.1 / scale;
        detail += line ? 13 : 0;
        if (gridX % 80 < .8 / scale || gridY % 80 < 1.0 / scale) detail += 7;
        if (depth < .014 || depth > .982) detail -= 13;
      } else if (table) {
        const ring = Math.sin(y * 3.5 + Math.sin(x / 30) + Math.sin(x / 70 + y / 11));
        detail += Math.round(ring * 3) + (grain === 0 ? 5 : 0);
      } else {
        const window = x - (122 - y) * .45;
        const sunshine = Math.max(0, 1 - Math.abs(window - 31) / 33);
        detail += Math.round(sunshine * (day ? 10 : 5));
        if (grain === 2) detail -= 3;
      }
      const index = (y * WIDTH + x) * 4;
      pixels.data[index] = base[0] + detail + warmth;
      pixels.data[index + 1] = base[1] + detail + warmth * .68;
      pixels.data[index + 2] = base[2] + detail + warmth * .32;
      pixels.data[index + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);

  function rect(color: string, x: number, y: number, w: number, h: number) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  }
  function polygon(color: string, points: Point[]) {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fill();
  }

  // A sliver of the workshop shelf sits outside the clear pane.
  const shadow = day ? '#66685a' : '#414540';
  rect(shadow, 0, 49, 43, 3);
  rect(day ? '#b38f6e' : '#826d56', 0, 47, 43, 3);
  rect(day ? '#cbad83' : '#978162', 0, 46, 42, 1);
  rect(day ? '#766958' : '#5b564b', 8, 26, 5, 20);
  rect(day ? '#a88465' : '#836c58', 13, 23, 5, 23);
  rect(day ? '#717b6b' : '#566258', 19, 28, 4, 18);
  polygon(day ? '#9e8f74' : '#776f5f', [[23,27],[28,25],[33,44],[29,46]]);
  rect(day ? '#99866a' : '#686353', 3, 52, 3, 8);
  rect(day ? '#464e48' : '#343c38', 0, DESK_Y - 2, WIDTH, 2);
  rect(day ? '#c09369' : '#936e54', 0, DESK_Y, WIDTH, 1);

  // Worn pencil holder at the right edge of the workbench.
  polygon(day ? '#7c735c' : '#655d4e', [[235,119],[253,119],[251,135],[237,135]]);
  rect(day ? '#a99979' : '#85785e', 234, 117, 20, 3);
  rect(day ? '#4a5e53' : '#3f524a', 238, 100, 2, 18);
  polygon(day ? '#a8885f' : '#8c7757', [[244,118],[248,96],[249,96],[247,118]]);
  rect(day ? '#835f50' : '#755d4e', 242, 107, 2, 11);

  // The housing and both mint feet make contact with this soft stepped shadow.
  for (let layer = 3; layer > 0; layer--) {
    ctx.fillStyle = 'rgba(10, 26, 24, 0.10)';
    ctx.beginPath();
    ctx.ellipse(130, 197, 62 + layer * 5, 3 + layer * 2, -.022, 0, Math.PI * 2);
    ctx.fill();
  }
  rect(day ? '#587069' : '#3b5049', 54, 199, 17, 2);
  rect(day ? '#587069' : '#3b5049', 184, 199, 17, 2);

  // Small printed registration marks along the lower edge of the cutting mat.
  for (let x = 14; x < WIDTH; x += 8) {
    rect(day ? '#97a399' : '#73817a', x, 216, 1, x % 32 === 14 ? 3 : 1);
  }
}

export function PixelRoom({ day }: { day: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d', { alpha: false });
    if (context) drawRoom(context, day);
  }, [day]);

  return (
    <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-hidden="true"
      style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', imageRendering: 'pixelated', pointerEvents: 'none' }} />
  );
}
