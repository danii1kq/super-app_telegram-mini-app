import { useEffect, useRef } from 'react';

/**
 * The room.
 *
 * A warm little room, the kind you would actually keep a fish tank in: cream
 * walls with a sunlit patch, a window with curtains, framed pictures, a plant,
 * and a wooden floor with boards running toward the viewer. The desk stands on
 * that floor against the wall, and the tank stands on the desk.
 *
 * The palette is deliberately warm in both modes. Night is not a blue void here,
 * it is the same room with the lamp on and the window dark.
 */
const WIDTH = 256;
const HEIGHT = 554;

/**
 * The desk.
 *
 * DESK is where the tabletop's front face begins, EDGE is how thick that face
 * is, and TOP is how deep the visible surface runs. DESK_SURFACE is the line the
 * tank and the food packet stand on, exported so nothing has to guess it.
 */
const DESK = 0.78;
const EDGE = 0.018;
const TOP = 0.022;

export const DESK_SURFACE = DESK + EDGE;

type Point = readonly [number, number];
type Tint = readonly [number, number, number];

function drawRoom(ctx: CanvasRenderingContext2D, day: boolean) {
  const pixels = ctx.createImageData(WIDTH, HEIGHT);
  const deskY = Math.round(DESK * HEIGHT);
  const edgeH = Math.round(EDGE * HEIGHT);
  const woodY = deskY + edgeH;
  const floorTop = woodY + Math.round(TOP * HEIGHT) + Math.round(0.03 * HEIGHT);

  // Warm walls, warm wood. Night keeps the same hues, just dimmer and lit by
  // the lamp instead of the window.
  const wall: Tint = day ? [252, 234, 208] : [104, 84, 76];
  const wallLow: Tint = day ? [242, 219, 188] : [88, 70, 64];
  const woodTop: Tint = day ? [214, 156, 104] : [132, 90, 60];
  const woodEdge: Tint = day ? [168, 114, 74] : [96, 64, 44];
  const floorLight: Tint = day ? [210, 160, 112] : [122, 84, 56];
  const floorDark: Tint = day ? [186, 138, 94] : [104, 70, 48];

  for (let y = 0; y < HEIGHT; y++) {
    const onEdge = y >= deskY && y < woodY;
    const onDesk = y >= woodY && y < floorTop;
    const below = y >= floorTop;

    for (let x = 0; x < WIDTH; x++) {
      const grain = ((x * 1039 + y * 823) ^ (x * y * 839)) & 31;
      // Sunlight falls through the window and pools on the wall and the desk.
      const sun = Math.max(0, 1 - Math.hypot((x - 128) / 128, (y - 150) / 190));
      const warmth = (day ? 34 : 30) * sun * sun;

      let base: Tint;
      let detail = grain % 4 - 1;

      if (onEdge) {
        // The front face of the tabletop: darker, with a lit top lip.
        base = woodEdge;
        if (y === deskY) detail += 14;
        if (y === woodY - 1) detail -= 10;
      } else if (onDesk) {
        // The tabletop: oak grain running along its length.
        base = woodTop;
        const plank = Math.sin(y * 1.6 + Math.sin(x / 30) + Math.sin(x / 64 + y / 8));
        detail += Math.round(plank * 3) + (grain === 0 ? 5 : 0);
      } else if (below) {
        // Floorboards, widening as they come toward the viewer.
        const depth = (y - floorTop) / Math.max(1, HEIGHT - floorTop);
        const boardWidth = 16 + depth * 30;
        const boardPos = (x - WIDTH / 2) / boardWidth + 40;
        const seam = Math.abs(boardPos % 1) < .04;
        base = Math.floor(boardPos) % 2 === 0 ? floorLight : floorDark;
        detail += seam ? -15 : (grain % 3) - 1;
        detail += Math.round(depth * 8);
      } else {
        // The wall: a soft vertical gradient, brighter near the window.
        base = x < 26 || x > 230 ? wallLow : wall;
        const shade = Math.max(0, 1 - Math.abs(x - 128) / 200);
        detail += Math.round(shade * 3);
      }

      const index = (y * WIDTH + x) * 4;
      pixels.data[index] = base[0] + detail + warmth;
      pixels.data[index + 1] = base[1] + detail + warmth * .78;
      pixels.data[index + 2] = base[2] + detail + warmth * .52;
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

  // --- The window: sky, a strip of green outside, and a frame.
  const winX = 58, winY = 44, winW = 140, winH = 168;
  rect(day ? '#bfe4f2' : '#1a2438', winX, winY, winW, winH);
  // A soft sky gradient: lighter at the top.
  for (let i = 0; i < winH; i += 2) {
    const t = i / winH;
    ctx.fillStyle = day
      ? `rgba(255, 255, 255, ${(0.35 * (1 - t)).toFixed(3)})`
      : `rgba(120, 150, 200, ${(0.16 * (1 - t)).toFixed(3)})`;
    ctx.fillRect(winX, winY + i, winW, 2);
  }
  // Trees and rooftops below the skyline.
  for (let bx = winX + 2; bx < winX + winW - 2; bx += 9) {
    const tall = 16 + ((bx * 13) % 24);
    rect(day ? '#8fbf7a' : '#243a34', bx, winY + winH - tall, 7, tall);
  }
  rect(day ? '#7aa868' : '#1e332e', winX, winY + winH - 10, winW, 10);
  // Window frame and mullions.
  const frame = day ? '#f6efe2' : '#3a3f52';
  rect(frame, winX, winY, winW, 5);
  rect(frame, winX, winY + winH - 5, winW, 5);
  rect(frame, winX, winY, 5, winH);
  rect(frame, winX + winW - 5, winY, 5, winH);
  rect(frame, winX + winW / 2 - 2, winY, 4, winH);
  rect(frame, winX, winY + winH / 2 - 2, winW, 4);
  // The sill.
  rect(day ? '#e2d3bd' : '#33384a', winX - 7, winY + winH, winW + 14, 6);

  // --- Curtains: soft folds either side of the glass.
  const curtain = day ? '#7fb3b8' : '#3f5a63';
  const curtainLit = day ? '#9ccbd0' : '#4d6d77';
  for (const side of [0, 1]) {
    const cx = side === 0 ? winX - 16 : winX + winW + 2;
    rect(curtain, cx, winY - 6, 14, winH + 14);
    for (let f = 0; f < 3; f++) {
      rect(f % 2 === 0 ? curtainLit : curtain, cx + 2 + f * 4, winY - 6, 2, winH + 14);
    }
  }
  // The rod.
  rect(day ? '#b08a5e' : '#4a4238', winX - 20, winY - 9, winW + 40, 3);

  // --- Framed pictures on the wall.
  const frameDark = day ? '#a8763f' : '#4a3a2c';
  const frameLight = day ? '#c99457' : '#5c4836';
  // Left picture: a little plant in a pot.
  rect(frameDark, 10, 78, 34, 44);
  rect(day ? '#f7f0e0' : '#2c2f3e', 13, 81, 28, 38);
  rect(day ? '#6fae63' : '#2e4a3a', 22, 92, 10, 14);
  rect(day ? '#5b9450' : '#264034', 18, 98, 6, 8);
  rect(day ? '#5b9450' : '#264034', 30, 96, 6, 10);
  rect(day ? '#c07a52' : '#5a3a2c', 21, 106, 12, 8);
  // Right picture: a little landscape.
  rect(frameLight, 212, 86, 36, 40);
  rect(day ? '#f7f0e0' : '#2c2f3e', 215, 89, 30, 34);
  rect(day ? '#a9d6e8' : '#22303f', 215, 89, 30, 18);
  rect(day ? '#8fbf7a' : '#2a4438', 215, 107, 30, 16);
  rect(day ? '#e8c46a' : '#4a4230', 228, 96, 6, 6);

  // --- A small shelf with books, right of the window.
  rect(day ? '#b08a5e' : '#4a4238', 206, 150, 44, 4);
  rect(day ? '#c96f5a' : '#5c3a34', 210, 136, 7, 14);
  rect(day ? '#5a8fa8' : '#33465a', 219, 132, 6, 18);
  rect(day ? '#d9a94e' : '#5c4a2c', 227, 139, 7, 11);
  rect(day ? '#7fa86a' : '#3a4a34', 236, 134, 6, 16);

  // --- A plant on the floor at the left, in a terracotta pot.
  const potTop = floorTop - 22;
  polygon(day ? '#c47a52' : '#6a4432', [[4, potTop], [30, potTop], [27, floorTop + 4], [7, floorTop + 4]]);
  rect(day ? '#d98d61' : '#7a4e38', 2, potTop - 4, 30, 6);
  // Leaves: a few tall blades and a couple of broad ones.
  for (const [lx, ly, lw, lh] of [[8, potTop - 40, 6, 38], [17, potTop - 50, 5, 48], [2, potTop - 30, 5, 28], [24, potTop - 34, 5, 32]] as const) {
    rect(day ? '#4e8a4a' : '#2e4a34', lx, ly, lw, lh);
    rect(day ? '#63a35a' : '#3a5c40', lx, ly, 2, lh);
  }
  polygon(day ? '#5c9a52' : '#35543a', [[20, potTop - 28], [34, potTop - 44], [38, potTop - 38], [24, potTop - 22]]);
  polygon(day ? '#5c9a52' : '#35543a', [[6, potTop - 24], [-2, potTop - 42], [2, potTop - 46], [12, potTop - 28]]);

  // --- The desk lamp.
  //
  // It stands in the left corner of the desk, small enough to fit beside the
  // tank: a round base, a short post, a jointed arm and a cone shade tipped at
  // the glass. Drawn as one connected shape, because a shade that does not touch
  // its arm reads as a floating box.
  const lampBody = day ? '#c0705a' : '#8a4e3e';
  const lampDark = day ? '#96503e' : '#6e3c30';
  const lampLit = day ? '#ffe9b8' : '#ffd79a';

  // Base, sitting on the wood.
  ctx.fillStyle = lampDark;
  ctx.beginPath();
  ctx.ellipse(26, woodY + 1, 15, 4.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = lampBody;
  ctx.beginPath();
  ctx.ellipse(26, woodY - 1, 12, 3.5, 0, 0, Math.PI * 2);
  ctx.fill();

  // Post, from the base up to the elbow.
  rect(lampBody, 23, 372, 6, woodY - 374);
  rect(lampDark, 27, 372, 2, woodY - 374);

  // Elbow.
  rect(lampDark, 20, 364, 12, 10);

  // Arm: a short bar angling right and up.
  polygon(lampBody, [[23, 368], [30, 364], [50, 344], [44, 338]]);

  // Shade: a cone whose neck sits on the arm's end and whose mouth opens down.
  polygon(lampDark, [[40, 336], [62, 330], [70, 358], [46, 366]]);
  polygon(lampBody, [[43, 339], [59, 334], [66, 355], [49, 362]]);
  // The lit mouth.
  polygon(lampLit, [[49, 363], [69, 357], [67, 364], [51, 370]]);

  // --- A mug on the desk, right of the tank.
  rect(day ? '#e8dcc8' : '#6a6050', 172, woodY - 18, 15, 18);
  rect(day ? '#f4ebda' : '#7a7060', 172, woodY - 20, 15, 3);
  ctx.strokeStyle = day ? '#e8dcc8' : '#6a6050';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(189, woodY - 9, 5, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  // --- Desk legs, from under the tabletop to the floor.
  const legTop = woodY + Math.round(TOP * HEIGHT);
  const legFoot = HEIGHT - Math.round(0.02 * HEIGHT);
  for (const legX of [16, 228]) {
    rect(day ? '#a8763f' : '#5a3e28', legX, legTop, 13, legFoot - legTop);
    rect(day ? '#c08a52' : '#6e4a30', legX, legTop, 3, legFoot - legTop);
    rect(day ? '#7d5730' : '#422c1c', legX + 10, legTop, 3, legFoot - legTop);
    // A foot, so the leg meets the floor with weight.
    rect(day ? '#8a6038' : '#4a3220', legX - 1, legFoot - 6, 15, 6);
  }

  // --- Skirting where the wall meets the floor.
  rect(day ? '#e6d6c0' : '#3a3a4a', 0, floorTop - 5, WIDTH, 5);
  rect(day ? '#d2bfa6' : '#2e2e3c', 0, floorTop, WIDTH, 2);

  // --- Contact shadow where the tank meets the desk.
  for (let layer = 3; layer > 0; layer--) {
    ctx.fillStyle = 'rgba(40, 22, 12, 0.13)';
    ctx.beginPath();
    ctx.ellipse(128, woodY + 2, 54 + layer * 8, 2 + layer * 2, 0, 0, Math.PI * 2);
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
