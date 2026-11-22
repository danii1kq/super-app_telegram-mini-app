import { useEffect, useRef } from 'react';

/**
 * The room.
 *
 * A small room at night: a wall with a window onto a city, a wooden desk with a
 * visible top, front edge and legs, and the clutter that makes a desk feel
 * lived in. The tank stands on that desk.
 *
 * The canvas is portrait, matching a phone screen, because a square canvas
 * stretched to fill a tall viewport turns every vertical line into a smear and
 * every circle into an ellipse. Everything is laid out in fractions of the
 * canvas so the proportions survive any screen.
 */
const WIDTH = 256;
const HEIGHT = 554;

/**
 * The tabletop.
 *
 * DESK is where the table's front face begins and EDGE is how thick that face
 * is, so the wood you can actually stand something on starts at DESK + EDGE.
 * That sum is exported: the tank and the food packet both anchor to it, and a
 * single number means they cannot drift apart from the drawing.
 */
const DESK = 0.78;
const EDGE = 0.018;
/** How deep the visible tabletop is, as a share of the height. */
const TOP = 0.022;

/**
 * Where the wood surface is, as a share of the canvas height.
 *
 * This is the back edge of the tabletop: the line the tank's feet and the food
 * packet stand on. The wood extends TOP further down, so there is visible
 * surface in front of whatever is standing there.
 */
export const DESK_SURFACE = DESK + EDGE;

type Point = readonly [number, number];

function drawRoom(ctx: CanvasRenderingContext2D, day: boolean) {
  const pixels = ctx.createImageData(WIDTH, HEIGHT);
  const deskY = Math.round(DESK * HEIGHT);
  const edgeH = Math.round(EDGE * HEIGHT);

  const wall: [number, number, number] = day ? [150, 142, 126] : [26, 31, 45];
  // The floor: warmer than the wall, so the desk stands on a surface instead of
  // stopping in the dark.
  const floorLight: [number, number, number] = day ? [124, 104, 84] : [46, 40, 38];
  const floorDark: [number, number, number] = day ? [104, 86, 69] : [36, 31, 30];
  /** Where the wall ends and the floor begins. */
  const floorTop = deskY + edgeH + Math.round(TOP * HEIGHT) + Math.round(0.04 * HEIGHT);
  const wood: [number, number, number] = day ? [178, 130, 90] : [124, 84, 56];
  const woodEdge: [number, number, number] = day ? [142, 100, 67] : [80, 54, 36];

  for (let y = 0; y < HEIGHT; y++) {
    const onEdge = y >= deskY && y < deskY + edgeH;
    const onDesk = y >= deskY + edgeH;
    const below = y >= floorTop;

    for (let x = 0; x < WIDTH; x++) {
      const grain = ((x * 1039 + y * 823) ^ (x * y * 839)) & 31;
      // The lamp hangs above the tank, so its light pools around the middle.
      const lamp = Math.max(0, 1 - Math.hypot((x - 118) / 150, (y - 300) / 250));
      const warmth = (day ? 20 : 42) * lamp * lamp;

      let base: [number, number, number];
      let detail = grain % 4 - 1;

      if (onEdge) {
        base = woodEdge;
        if (y === deskY) detail += 12;
        if (y === deskY + edgeH - 1) detail -= 9;
      } else if (onDesk && !below) {
        base = wood;
        const plank = Math.sin(y * 1.4 + Math.sin(x / 34) + Math.sin(x / 71 + y / 9));
        detail += Math.round(plank * 3) + (grain === 0 ? 4 : 0);
      } else if (below) {
        // Floorboards, running away from the viewer: the boards widen as they
        // come closer, and a seam every board gives the floor its grain.
        const depth = (y - floorTop) / Math.max(1, HEIGHT - floorTop);
        const boardWidth = 14 + depth * 26;
        const boardPos = (x - WIDTH / 2) / boardWidth + 40;
        const seam = Math.abs(boardPos % 1) < .045;
        const tint = Math.floor(boardPos) % 2 === 0 ? floorLight : floorDark;
        base = tint;
        detail += seam ? -13 : (grain % 3) - 1;
        detail += Math.round(depth * 9);
      } else {
        base = wall;
        const shade = Math.max(0, 1 - Math.abs(x - 128) / 200);
        detail += Math.round(shade * 4);
      }

      const index = (y * WIDTH + x) * 4;
      pixels.data[index] = base[0] + detail + warmth;
      pixels.data[index + 1] = base[1] + detail + warmth * .74;
      pixels.data[index + 2] = base[2] + detail + warmth * .4;
      pixels.data[index + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);

  const rect = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  };
  const polygon = (color: string, points: Point[]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fill();
  };

  // --- Window onto the city, upper half of the wall.
  const winX = 58, winY = 46, winW = 140, winH = 168;
  rect(day ? '#a9b6c2' : '#0e1728', winX, winY, winW, winH);

  // Skyline: buildings of varied height with lit windows.
  for (let bx = winX + 3; bx < winX + winW - 3; bx += 13) {
    const tall = 46 + ((bx * 17) % 62);
    const top = winY + winH - tall;
    rect(day ? '#8d9aa7' : '#152238', bx, top, 11, tall);
    for (let wy = top + 5; wy < winY + winH - 4; wy += 7) {
      for (let wx = bx + 2; wx < bx + 10; wx += 4) {
        const lit = ((wx * 7 + wy * 13) % 9) < (day ? 1 : 4);
        if (!lit) continue;
        rect(day ? '#c6d2dc' : ((wx + wy) % 3 === 0 ? '#ffcf85' : '#8fb9dd'), wx, wy, 2, 3);
      }
    }
  }

  // Window frame, mullions and sill.
  const frame = day ? '#6f5b47' : '#2b3546';
  rect(frame, winX, winY, winW, 4);
  rect(frame, winX, winY + winH - 4, winW, 4);
  rect(frame, winX, winY, 4, winH);
  rect(frame, winX + winW - 4, winY, 4, winH);
  rect(frame, winX + winW / 2 - 1, winY, 3, winH);
  rect(frame, winX, winY + winH / 2 - 1, winW, 3);
  rect(day ? '#8a7660' : '#38425a', winX - 6, winY + winH, winW + 12, 5);

  // The lamp stands at the left edge: a base on the desk, a straight post, and
  // a dome shade hanging over the tank rim. Drawn with arcs so the shade is a
  // real dome instead of a skewed polygon.
  const lampBody = day ? '#b4705a' : '#c0705a';
  const lampDark = day ? '#8d5442' : '#96503e';
  const lampLit = day ? '#f7dfb4' : '#ffd79a';

  // Base, standing on the wood surface rather than hovering above it.
  const woodY = deskY + edgeH;
  ctx.fillStyle = lampDark;
  ctx.beginPath();
  ctx.ellipse(26, woodY + 1, 20, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = lampBody;
  ctx.beginPath();
  ctx.ellipse(26, woodY - 1, 17, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Post, straight up from the base.
  rect(lampBody, 22, 168, 7, woodY - 174);
  rect(lampDark, 27, 168, 2, woodY - 174);

  // Elbow.
  rect(lampDark, 18, 160, 15, 12);

  // Arm, a clean bar angled up and right.
  polygon(lampBody, [[22, 164], [30, 158], [74, 122], [68, 114]]);
  polygon(lampDark, [[22, 164], [26, 161], [70, 118], [68, 114]]);

  // Dome shade: a half-circle with a flat mouth, tipped toward the water.
  ctx.save();
  ctx.translate(78, 112);
  ctx.rotate(-0.28);
  ctx.fillStyle = lampDark;
  ctx.beginPath();
  ctx.arc(0, 0, 26, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = lampBody;
  ctx.beginPath();
  ctx.arc(0, -1, 23, Math.PI, 0);
  ctx.closePath();
  ctx.fill();
  // The lit mouth.
  ctx.fillStyle = lampLit;
  ctx.beginPath();
  ctx.ellipse(0, 0, 26, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // --- Potted plant at the left edge of the desk.
  polygon(day ? '#9c5f47' : '#8a4f3c', [[8, woodY - 30], [40, woodY - 30], [36, woodY + 2], [12, woodY + 2]]);
  rect(day ? '#b07054' : '#9c5a44', 6, woodY - 33, 36, 5);
  for (const [px, py, w, h] of [[14, deskY - 74, 8, 42], [26, deskY - 84, 7, 52], [6, deskY - 62, 7, 30]] as const) {
    rect(day ? '#4e7a4a' : '#3f6b45', px, py, w, h);
    rect(day ? '#5f8f56' : '#4d7d50', px, py, 2, h);
  }

  // --- Books stacked at the right edge.
  rect(day ? '#8a5a4a' : '#7d4a3e', 196, woodY - 9, 46, 9);
  rect(day ? '#5f6f7d' : '#4a5a6b', 200, woodY - 18, 40, 9);
  rect(day ? '#a08a5e' : '#8a7550', 198, woodY - 25, 42, 7);

  // --- A mug on the right, because every desk has one.
  rect(day ? '#c8bda8' : '#a89b86', 168, woodY - 19, 16, 19);
  rect(day ? '#ded4c0' : '#bdb09a', 168, woodY - 21, 16, 3);
  ctx.strokeStyle = day ? '#c8bda8' : '#a89b86';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(186, woodY - 9, 5, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  // --- Desk legs, from under the tabletop all the way to the floor.
  //
  // The desk stands in front of the wall, so its feet meet the floor low in the
  // frame, near the viewer, not at the skirting line behind it. A desk whose
  // legs stop in mid-air reads as a floating slab.
  const legTop = deskY + edgeH + Math.round(TOP * HEIGHT);
  const legFoot = HEIGHT - Math.round(0.03 * HEIGHT);
  const legH = legFoot - legTop;
  for (const legX of [18, 226]) {
    // The leg itself, lit on the left and shaded on the right.
    rect(day ? '#7d5a3e' : '#4e3524', legX, legTop, 12, legH);
    rect(day ? '#8f6a48' : '#5e412c', legX, legTop, 3, legH);
    rect(day ? '#5f442d' : '#3a2719', legX + 9, legTop, 3, legH);
    // A foot, so the leg meets the floor with weight instead of a cut edge.
    rect(day ? '#6a4c33' : '#33251a', legX - 1, legFoot - 6, 14, 6);
  }

  // --- Contact shadow where the tank meets the desk.
  for (let layer = 3; layer > 0; layer--) {
    ctx.fillStyle = 'rgba(6, 14, 16, 0.15)';
    ctx.beginPath();
    ctx.ellipse(128, deskY + 1, 54 + layer * 8, 2 + layer * 2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function PixelRoom({ day }: { day: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const context = canvasRef.current?.getContext('2d', { alpha: false });
    if (context) drawRoom(context, day);
  }, [day]);

  // Publish the desk line to the scene, so the tank and the packet stand on the
  // wood the canvas actually drew instead of on a percentage someone guessed.
  useEffect(() => {
    canvasRef.current?.parentElement?.style.setProperty(
      '--desk-line',
      ((1 - DESK_SURFACE) * 100).toFixed(2) + '%',
    );
  }, []);

  return (
    <canvas ref={canvasRef} width={WIDTH} height={HEIGHT} aria-hidden="true"
      style={{ position: 'absolute', inset: 0, display: 'block', width: '100%', height: '100%', imageRendering: 'pixelated', pointerEvents: 'none' }} />
  );
}
