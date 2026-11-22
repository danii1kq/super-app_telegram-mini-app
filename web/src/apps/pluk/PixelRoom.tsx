import { useEffect, useRef } from 'react';

/**
 * The room.
 *
 * A quiet room on a rainy afternoon: a tall window onto a wet forest, heavy
 * curtains, a wooden desk with a drawer unit, ferns in terracotta pots, and a
 * warm lamp that is the only warm thing in a cool green room. The tank stands on
 * the desk.
 *
 * The palette is cool on purpose. Green walls, blue-grey rain, dark timber. The
 * one warm note is the lamp, which is what makes the room feel lived in instead
 * of staged.
 */
const WIDTH = 256;
const HEIGHT = 554;

/**
 * The desk.
 *
 * DESK_TOP is the back edge of the tabletop: the line the tank stands on. The
 * surface runs TOP further down, then the front face, then the floor. Exported
 * so the tank and the food packet anchor to the wood the canvas actually drew.
 */
const DESK_TOP = 0.78;
const TOP = 0.024;
const FACE = 0.016;

export const DESK_SURFACE = DESK_TOP;

type Point = readonly [number, number];
type Tint = readonly [number, number, number];

function drawRoom(ctx: CanvasRenderingContext2D, day: boolean) {
  const pixels = ctx.createImageData(WIDTH, HEIGHT);
  const deskY = Math.round(DESK_TOP * HEIGHT);
  const faceY = deskY + Math.round(TOP * HEIGHT);
  const floorY = faceY + Math.round(FACE * HEIGHT);

  // Cool green room, warm lamp. Night is the same room with the window dark.
  const wall: Tint = day ? [74, 100, 96] : [44, 60, 60];
  const wallLow: Tint = day ? [64, 88, 85] : [38, 52, 53];
  const woodTop: Tint = day ? [156, 108, 68] : [104, 72, 46];
  const woodFace: Tint = day ? [116, 78, 48] : [76, 50, 32];
  const floorLight: Tint = day ? [138, 96, 62] : [92, 64, 42];
  const floorDark: Tint = day ? [118, 80, 51] : [78, 53, 35];

  for (let y = 0; y < HEIGHT; y++) {
    const onTop = y >= deskY && y < faceY;
    const onFace = y >= faceY && y < floorY;
    const onFloor = y >= floorY;

    for (let x = 0; x < WIDTH; x++) {
      const grain = ((x * 1039 + y * 823) ^ (x * y * 839)) & 31;
      // The lamp pools warm light on the desk and the wall behind it.
      const lamp = Math.max(0, 1 - Math.hypot((x - 62) / 118, (y - 330) / 168));
      const warmth = (day ? 26 : 40) * lamp * lamp;

      let base: Tint;
      let detail = grain % 4 - 1;

      if (onTop) {
        // The tabletop: oak grain running along its length.
        base = woodTop;
        const plank = Math.sin(y * 1.7 + Math.sin(x / 28) + Math.sin(x / 61 + y / 7));
        detail += Math.round(plank * 3) + (grain === 0 ? 5 : 0);
        if (y === deskY) detail += 12;
      } else if (onFace) {
        // The front edge of the tabletop, in shadow.
        base = woodFace;
        if (y === faceY) detail -= 8;
      } else if (onFloor) {
        // Floorboards, widening as they come toward the viewer.
        const depth = (y - floorY) / Math.max(1, HEIGHT - floorY);
        const boardWidth = 15 + depth * 26;
        const boardPos = (x - WIDTH / 2) / boardWidth + 40;
        const seam = Math.abs(boardPos % 1) < .045;
        base = Math.floor(boardPos) % 2 === 0 ? floorLight : floorDark;
        detail += seam ? -14 : (grain % 3) - 1;
        detail += Math.round(depth * 7);
      } else {
        // The wall: cool green, darker toward the corners.
        base = x < 22 || x > 234 ? wallLow : wall;
        const shade = Math.max(0, 1 - Math.abs(x - 128) / 210);
        detail += Math.round(shade * 3);
      }

      const index = (y * WIDTH + x) * 4;
      pixels.data[index] = base[0] + detail + warmth;
      pixels.data[index + 1] = base[1] + detail + warmth * .74;
      pixels.data[index + 2] = base[2] + detail + warmth * .46;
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

  // --- The window: a tall pane onto a wet forest.
  const winX = 46, winY = 54, winW = 164, winH = 196;

  // Sky: a flat rainy grey-blue, lighter at the top.
  rect(day ? '#8fa8ad' : '#1b2830', winX, winY, winW, winH);
  for (let i = 0; i < winH; i += 3) {
    const t = i / winH;
    ctx.fillStyle = day
      ? `rgba(255, 255, 255, ${(0.22 * (1 - t)).toFixed(3)})`
      : `rgba(120, 150, 170, ${(0.10 * (1 - t)).toFixed(3)})`;
    ctx.fillRect(winX, winY + i, winW, 3);
  }

  // The forest: dark conifers in three depth bands, the far ones lighter.
  const bands = [
    { color: day ? '#5f7d72' : '#1a2a2c', base: winY + winH - 44, h: 46, step: 13 },
    { color: day ? '#47645c' : '#142224', base: winY + winH - 22, h: 54, step: 11 },
    { color: day ? '#334c47' : '#0e1a1c', base: winY + winH - 4, h: 62, step: 9 },
  ];
  for (const band of bands) {
    for (let bx = winX - 6; bx < winX + winW + 6; bx += band.step) {
      const tall = band.h - ((bx * 7) % 18);
      // A conifer: a stack of narrowing triangles.
      for (let tier = 0; tier < 3; tier++) {
        const tw = (band.step - 2) * (1 - tier * .22);
        const ty = band.base - tall + tier * (tall / 3.4);
        polygon(band.color, [
          [bx + band.step / 2, ty],
          [bx + band.step / 2 - tw / 2, ty + tall / 2.6],
          [bx + band.step / 2 + tw / 2, ty + tall / 2.6],
        ]);
      }
    }
    rect(band.color, winX, band.base, winW, winH - (band.base - winY));
  }

  // Rain: fine diagonal streaks across the glass.
  for (let i = 0; i < 150; i++) {
    const rx = winX + ((i * 37) % winW);
    const ry = winY + ((i * 61) % winH);
    const len = 7 + (i % 5) * 3;
    ctx.strokeStyle = day ? 'rgba(226, 244, 248, 0.5)' : 'rgba(150, 190, 205, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - 2, ry + len);
    ctx.stroke();
  }

  // Droplets clinging to the glass.
  for (let i = 0; i < 26; i++) {
    const dx = winX + 6 + ((i * 53) % (winW - 12));
    const dy = winY + 8 + ((i * 71) % (winH - 16));
    ctx.fillStyle = day ? 'rgba(240, 252, 255, 0.55)' : 'rgba(170, 205, 220, 0.3)';
    ctx.beginPath();
    ctx.ellipse(dx, dy, 1.2, 1.8, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Window frame: a pale painted timber, with mullions.
  const frame = day ? '#cfd8cf' : '#3a4a4a';
  rect(frame, winX - 4, winY - 4, winW + 8, 5);
  rect(frame, winX - 4, winY + winH - 1, winW + 8, 5);
  rect(frame, winX - 4, winY - 4, 5, winH + 8);
  rect(frame, winX + winW - 1, winY - 4, 5, winH + 8);
  rect(frame, winX + winW / 2 - 2, winY, 3, winH);
  rect(frame, winX, winY + winH / 2 - 2, winW, 3);
  // The sill, with a shadow under it.
  rect(day ? '#b9c4ba' : '#33423f', winX - 8, winY + winH + 4, winW + 16, 6);
  rect(day ? '#8fa096' : '#26332f', winX - 8, winY + winH + 10, winW + 16, 2);

  // --- Curtains: heavy folds either side, gathered at the top.
  const curtain = day ? '#3f6b63' : '#25403c';
  const curtainLit = day ? '#54857a' : '#2e4f49';
  for (const side of [0, 1]) {
    const cx = side === 0 ? winX - 26 : winX + winW + 4;
    rect(curtain, cx, winY - 10, 22, winH + 26);
    for (let f = 0; f < 4; f++) {
      rect(f % 2 === 0 ? curtainLit : curtain, cx + 3 + f * 5, winY - 10, 2, winH + 26);
    }
  }
  // The rod and its finials.
  rect(day ? '#8a6a44' : '#4a3a2a', winX - 30, winY - 14, winW + 60, 4);
  rect(day ? '#a07c4e' : '#5a4632', winX - 32, winY - 17, 5, 10);
  rect(day ? '#a07c4e' : '#5a4632', winX + winW + 27, winY - 17, 5, 10);

  // --- A framed picture on the right wall.
  rect(day ? '#8a6a44' : '#4a3a2a', 220, 96, 30, 40);
  rect(day ? '#d8e0d4' : '#2a3634', 223, 99, 24, 34);
  rect(day ? '#7fa08a' : '#2e463e', 226, 108, 18, 20);
  rect(day ? '#a8c4a8' : '#3a5448', 226, 102, 18, 8);

  // --- The desk.
  //
  // A wooden desk with a drawer unit on the right, as in the reference: a top
  // with a visible surface, a front edge, two drawers with brass pulls, and
  // tapered legs. The tank stands on the top surface.
  const deskLeft = 8, deskRight = 248;

  // The tabletop surface and its front edge are already in the pixel loop; here
  // we add the drawer unit and the legs.
  const unitTop = faceY;
  const unitBottom = floorY + Math.round(0.10 * HEIGHT);
  const unitLeft = 168, unitRight = deskRight - 4;

  // Drawer unit body.
  rect(day ? '#8a5c36' : '#5a3c26', unitLeft, unitTop, unitRight - unitLeft, unitBottom - unitTop);
  // The two drawers.
  for (const [dy, dh] of [[unitTop + 6, 26], [unitTop + 38, 26]] as const) {
    rect(day ? '#a06e42' : '#6a4830', unitLeft + 5, dy, unitRight - unitLeft - 10, dh);
    rect(day ? '#7a5230' : '#4e3420', unitLeft + 5, dy + dh - 2, unitRight - unitLeft - 10, 2);
    // A brass pull.
    rect(day ? '#d9b46a' : '#8a7040', unitLeft + (unitRight - unitLeft) / 2 - 5, dy + dh / 2 - 1, 10, 3);
  }
  // A shadow under the unit.
  rect(day ? '#5a3c26' : '#33220f', unitLeft, unitBottom, unitRight - unitLeft, 3);

  // Legs: two on the left, tapered, and the unit carries the right side.
  for (const [lx, lw] of [[deskLeft + 4, 8], [deskLeft + 30, 7]] as const) {
    const legFoot = floorY + Math.round(0.10 * HEIGHT);
    rect(day ? '#8a5c36' : '#5a3c26', lx, faceY, lw, legFoot - faceY);
    rect(day ? '#6a4426' : '#402a18', lx + lw - 2, faceY, 2, legFoot - faceY);
    rect(day ? '#5a3c26' : '#33220f', lx - 1, legFoot, lw + 2, 3);
  }

  // --- A fern in a terracotta pot, standing on the floor at the left.
  const potTop = floorY + Math.round(0.02 * HEIGHT);
  const potH = Math.round(0.055 * HEIGHT);
  polygon(day ? '#a85a3e' : '#6a3a28', [[10, potTop], [46, potTop], [42, potTop + potH], [14, potTop + potH]]);
  rect(day ? '#c06a48' : '#7a4430', 8, potTop - 4, 40, 6);
  // Fronds: arcs of leaves fanning out from the pot.
  for (let f = 0; f < 9; f++) {
    const angle = -Math.PI / 2 + (f - 4) * 0.32;
    const len = 30 + (f % 3) * 9;
    const bx = 28, by = potTop - 4;
    const tipX = bx + Math.cos(angle) * len;
    const tipY = by + Math.sin(angle) * len;
    ctx.strokeStyle = day ? '#4e7a52' : '#2e4a34';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(bx + Math.cos(angle) * len * .55, by + Math.sin(angle) * len * .55 - 6, tipX, tipY);
    ctx.stroke();
    // A lighter edge on each frond.
    ctx.strokeStyle = day ? '#6a9a68' : '#3c5c40';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // --- A small potted plant on the desk, left of the tank.
  const deskPlantBase = deskY - 1;
  polygon(day ? '#a85a3e' : '#6a3a28', [[70, deskPlantBase - 14], [92, deskPlantBase - 14], [89, deskPlantBase], [73, deskPlantBase]]);
  rect(day ? '#c06a48' : '#7a4430', 68, deskPlantBase - 17, 26, 4);
  for (let f = 0; f < 6; f++) {
    const angle = -Math.PI / 2 + (f - 2.5) * 0.38;
    const len = 14 + (f % 2) * 6;
    ctx.strokeStyle = day ? '#5a8a5c' : '#33543a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(81, deskPlantBase - 17);
    ctx.quadraticCurveTo(81 + Math.cos(angle) * len * .6, deskPlantBase - 17 + Math.sin(angle) * len * .6, 81 + Math.cos(angle) * len, deskPlantBase - 17 + Math.sin(angle) * len);
    ctx.stroke();
  }

  // --- The lamp: a warm pool of light on the left of the desk.
  //
  // A small table lamp with a fabric shade, which is the only warm light in the
  // room. The glow is drawn as soft rings so it reads as light, not as a shape.
  const lampBaseX = 40, lampBaseY = deskY - 1;
  // The pool of light on the wall and the desk.
  for (let i = 5; i > 0; i--) {
    ctx.fillStyle = day ? `rgba(255, 214, 150, ${(0.05 + i * 0.012).toFixed(3)})` : `rgba(255, 206, 140, ${(0.07 + i * 0.016).toFixed(3)})`;
    ctx.beginPath();
    ctx.ellipse(lampBaseX + 4, lampBaseY - 40, 26 + i * 9, 30 + i * 11, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Base and stem.
  rect(day ? '#8a6a44' : '#4a3a2a', lampBaseX - 7, lampBaseY - 6, 22, 6);
  rect(day ? '#c9a86a' : '#7a6440', lampBaseX + 1, lampBaseY - 42, 4, 36);
  // Shade: a trapezoid, warm and glowing.
  polygon(day ? '#f0d9a8' : '#c9a86a', [[lampBaseX - 14, lampBaseY - 40], [lampBaseX + 22, lampBaseY - 40], [lampBaseX + 17, lampBaseY - 62], [lampBaseX - 9, lampBaseY - 62]]);
  rect(day ? '#ffe9b8' : '#e0bb7a', lampBaseX - 14, lampBaseY - 42, 36, 3);

  // --- A book and a mug on the desk, right of the tank.
  rect(day ? '#7a8a6a' : '#3e4a38', 196, deskY - 6, 26, 6);
  rect(day ? '#a8b89a' : '#4e5c48', 196, deskY - 8, 26, 3);
  rect(day ? '#d8d0c0' : '#6a6254', 226, deskY - 14, 12, 14);
  ctx.strokeStyle = day ? '#d8d0c0' : '#6a6254';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(239, deskY - 7, 4, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();

  // --- Contact shadow where the tank meets the desk.
  for (let layer = 3; layer > 0; layer--) {
    ctx.fillStyle = 'rgba(10, 20, 18, 0.16)';
    ctx.beginPath();
    ctx.ellipse(128, deskY + 1, 52 + layer * 7, 2 + layer * 2, 0, 0, Math.PI * 2);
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
