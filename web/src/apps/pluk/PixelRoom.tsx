import { useCallback, useEffect, useRef } from 'react';

/**
 * The room.
 *
 * A quiet room on a rainy afternoon: a tall window onto a wet conifer forest,
 * heavy curtains, a wooden desk with a drawer unit, ferns in terracotta pots,
 * and one warm lamp that is the only warm thing in a cool green room. The tank
 * stands on the desk.
 *
 * The palette is cool on purpose. Green walls, blue-grey rain, dark timber.
 * The one warm note is the lamp, which is what makes the room feel lived in
 * instead of staged.
 *
 * Everything is drawn in logical units of 256x554 and painted at twice that
 * size, so the edges stay clean on a phone. The canvas is scaled to the
 * viewport, and the aspect ratio of the logical grid matches a phone screen
 * closely enough that nothing stretches.
 */
const W = 256;
const H = 554;

/**
 * The desk, in canvas units.
 *
 * The tabletop is seen from slightly above, so it is a band: the back edge, the
 * visible surface, then the front edge hanging down. The tank stands on the
 * surface, which is why DESK_SURFACE is the middle of that band and not the
 * back edge.
 */
const DESK_BACK = 429;
const DESK_FRONT = 450;
const DESK_FACE = 462;
const WALL_FLOOR = 472;

/** The line the tank and the food packet stand on. */
export const DESK_SURFACE = 444 / H;

/** The window, published so the animated rain can be laid over the glass. */
export const WINDOW_RECT = { x: 58, y: 44, w: 132, h: 192 };

/** Where the lamp stands, and how far its light reaches. */
const LAMP_X = 22;
const LAMP_Y = 444;

/**
 * The tank's footprint on the desk.
 *
 * The tank is DOM, not canvas, so it is positioned in the same logical units
 * the room is painted in. These four numbers are the contract between the two.
 */
export const TANK_BOX = { x: 100, y: 280, w: 92, h: 164 };

/** The tank's footprint on the desk, so the contact shadow lands under it. */
const TANK_CENTER = TANK_BOX.x + TANK_BOX.w / 2;

const TAU = Math.PI * 2;

/**
 * How far the wall, the floor and the desk reach past the painted frame.
 *
 * The room is a portrait painting fitted into whatever screen it lands on. On
 * a phone the frame is the screen; on a wide screen the wall and the desk have
 * to continue past the frame, or the desk looks like a plank floating in a
 * void. These surfaces are drawn this far out and clipped by the canvas.
 */
const EXT = 2000;

type Palette = {
  wallTop: string; wallMid: string; wallLow: string;
  skyTop: string; skyLow: string;
  forest: readonly string[];
  wood: string; woodLight: string; woodDark: string;
  floor: string; floorDark: string; baseboard: string;
  frame: string; frameDark: string; sill: string;
  curtain: string; curtainLight: string; curtainDark: string;
  brass: string; brassDark: string;
  shade: string; shadeDark: string;
  pot: string; potRim: string; potDark: string; soil: string; leaf: string; leafLight: string;
  glow: string;
};

const DAY: Palette = {
  wallTop: '#2b4441', wallMid: '#3d5a55', wallLow: '#4a6761',
  skyTop: '#c3d2d1', skyLow: '#8ba3a7',
  forest: ['#7f9c95', '#61837b', '#456560', '#2e4a46'],
  wood: '#a9784a', woodLight: '#c99a63', woodDark: '#7a5330',
  floor: '#8a5f3c', floorDark: '#6d482c', baseboard: '#5d4a38',
  frame: '#c3cec6', frameDark: '#8e9c94', sill: '#b3bfb6',
  curtain: '#3d6a62', curtainLight: '#54857a', curtainDark: '#2a4d47',
  brass: '#c9a45e', brassDark: '#8a6c38',
  shade: '#f0d9a8', shadeDark: '#c9a86a',
  pot: '#a85a3e', potRim: '#c06a48', potDark: '#7d3f2a', soil: '#3a2a1c', leaf: '#4e7a52', leafLight: '#6a9a68',
  glow: 'rgba(255, 206, 140, ',
};

const NIGHT: Palette = {
  wallTop: '#16272a', wallMid: '#1f3436', wallLow: '#26403f',
  skyTop: '#1d2f3c', skyLow: '#16242e',
  forest: ['#2b4144', '#1e3033', '#142225', '#0b1517'],
  wood: '#6d4a2c', woodLight: '#8a6039', woodDark: '#4e341d',
  floor: '#4e3520', floorDark: '#3c2817', baseboard: '#3a2e22',
  frame: '#46565a', frameDark: '#2c3a3d', sill: '#3d4b4c',
  curtain: '#1f3b38', curtainLight: '#2c514b', curtainDark: '#142724',
  brass: '#a8854a', brassDark: '#6b5228',
  shade: '#e0bb7a', shadeDark: '#a8874e',
  pot: '#6a3a28', potRim: '#7a4430', potDark: '#4a2718', soil: '#241a12', leaf: '#2e4a34', leafLight: '#3c5c40',
  glow: 'rgba(255, 196, 122, ',
};

/**
 * A tile of fine noise.
 *
 * Flat gradients look like plastic. A little grain over everything reads as
 * paint on plaster, and it costs one small offscreen canvas.
 */
function noiseTile(size = 64): HTMLCanvasElement {
  const tile = document.createElement('canvas');
  tile.width = tile.height = size;
  const ctx = tile.getContext('2d');
  if (!ctx) return tile;
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const value = 112 + Math.random() * 32;
    image.data[i * 4] = image.data[i * 4 + 1] = image.data[i * 4 + 2] = value;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return tile;
}

/** A conifer, drawn as a trunk and three tiers of branches. */
function conifer(ctx: CanvasRenderingContext2D, x: number, base: number, height: number, width: number, color: string) {
  ctx.fillStyle = color;
  ctx.fillRect(x - 0.6, base - height, 1.2, height);
  for (let tier = 0; tier < 3; tier++) {
    const spread = width * (1 - tier * 0.26);
    const top = base - height + tier * (height / 3.1);
    ctx.beginPath();
    ctx.moveTo(x, top);
    ctx.lineTo(x - spread / 2, top + height / 2.4);
    ctx.lineTo(x + spread / 2, top + height / 2.4);
    ctx.closePath();
    ctx.fill();
  }
}

/** The wall, with a soft falloff to the corners and a warm patch by the lamp. */
function drawWall(ctx: CanvasRenderingContext2D, c: Palette) {
  const gradient = ctx.createLinearGradient(0, 0, 0, WALL_FLOOR);
  gradient.addColorStop(0, c.wallTop);
  gradient.addColorStop(0.55, c.wallMid);
  gradient.addColorStop(1, c.wallLow);
  ctx.fillStyle = gradient;
  ctx.fillRect(-EXT, -EXT, W + EXT * 2, WALL_FLOOR + EXT);

  // The lamp throws a soft ellipse of warmth onto the wall behind it.
  const wash = ctx.createRadialGradient(LAMP_X + 6, LAMP_Y - 96, 4, LAMP_X + 6, LAMP_Y - 96, 120);
  wash.addColorStop(0, c.glow + '0.20)');
  wash.addColorStop(0.5, c.glow + '0.07)');
  wash.addColorStop(1, c.glow + '0)');
  ctx.fillStyle = wash;
  ctx.fillRect(-EXT, -EXT, W + EXT * 2, WALL_FLOOR + EXT);

  // Corners fall away, which gives the flat wall some depth.
  const corners = ctx.createRadialGradient(W / 2, 250, 60, W / 2, 250, 250);
  corners.addColorStop(0, 'rgba(0,0,0,0)');
  corners.addColorStop(1, 'rgba(0,0,0,0.28)');
  ctx.fillStyle = corners;
  ctx.fillRect(-EXT, -EXT, W + EXT * 2, WALL_FLOOR + EXT);
}

/** The window: sky, a wet forest in four depth bands, and the frame. */
function drawWindow(ctx: CanvasRenderingContext2D, c: Palette) {
  const { x, y, w, h } = WINDOW_RECT;

  // Sky, lighter near the top where the cloud breaks.
  const sky = ctx.createLinearGradient(0, y, 0, y + h);
  sky.addColorStop(0, c.skyTop);
  sky.addColorStop(1, c.skyLow);
  ctx.fillStyle = sky;
  ctx.fillRect(x, y, w, h);

  // Four bands of conifers, each darker and taller than the one behind it.
  const bands = [
    { base: y + h - 58, height: 46, step: 15, width: 13, color: c.forest[0]! },
    { base: y + h - 40, height: 56, step: 13, width: 15, color: c.forest[1]! },
    { base: y + h - 20, height: 68, step: 11, width: 17, color: c.forest[2]! },
    { base: y + h + 2, height: 80, step: 9, width: 19, color: c.forest[3]! },
  ];
  for (const band of bands) {
    for (let bx = x - 10; bx < x + w + 10; bx += band.step) {
      const jitter = ((bx * 37) % 11) - 5;
      conifer(ctx, bx + band.step / 2, band.base, band.height + jitter, band.width, band.color);
    }
    // The ground under each band hides the trunks of the one behind.
    ctx.fillStyle = band.color;
    ctx.fillRect(x, band.base, w, y + h - band.base);
  }

  // Mist between the bands, so the forest has air in it.
  const mist = ctx.createLinearGradient(0, y + h - 90, 0, y + h);
  mist.addColorStop(0, 'rgba(210, 226, 224, 0)');
  mist.addColorStop(1, 'rgba(210, 226, 224, 0.20)');
  ctx.fillStyle = mist;
  ctx.fillRect(x, y + h - 90, w, 90);

  // Rain: fine diagonal streaks, denser near the bottom of the pane.
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.strokeStyle = 'rgba(226, 244, 248, 0.34)';
  ctx.lineWidth = 0.7;
  for (let i = 0; i < 220; i++) {
    const rx = x + ((i * 53) % w);
    const ry = y + ((i * 97) % h);
    const len = 5 + (i % 6) * 2.2;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - 1.6, ry + len);
    ctx.stroke();
  }
  // Droplets clinging to the glass, each with a highlight.
  for (let i = 0; i < 34; i++) {
    const dx = x + 4 + ((i * 71) % (w - 8));
    const dy = y + 6 + ((i * 113) % (h - 12));
    const r = 0.7 + (i % 4) * 0.35;
    ctx.fillStyle = 'rgba(240, 252, 255, 0.42)';
    ctx.beginPath();
    ctx.ellipse(dx, dy, r, r * 1.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
    ctx.beginPath();
    ctx.arc(dx - r * 0.3, dy - r * 0.5, r * 0.35, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // The frame: painted timber, with a lit inner edge and a shadowed outer one.
  ctx.fillStyle = c.frameDark;
  ctx.fillRect(x - 5, y - 5, w + 10, 5);
  ctx.fillRect(x - 5, y + h, w + 10, 6);
  ctx.fillRect(x - 5, y - 5, 5, h + 11);
  ctx.fillRect(x + w, y - 5, 5, h + 11);
  ctx.fillStyle = c.frame;
  ctx.fillRect(x - 4, y - 4, w + 8, 4);
  ctx.fillRect(x - 4, y + h + 1, w + 8, 4);
  ctx.fillRect(x - 4, y - 4, 4, h + 9);
  ctx.fillRect(x + w, y - 4, 4, h + 9);

  // Mullions: one vertical, one horizontal.
  ctx.fillStyle = c.frame;
  ctx.fillRect(x + w / 2 - 1.5, y, 3, h);
  ctx.fillRect(x, y + h / 2 - 1.5, w, 3);
  ctx.fillStyle = c.frameDark;
  ctx.fillRect(x + w / 2 - 1.5, y, 1, h);
  ctx.fillRect(x, y + h / 2 - 1.5, w, 1);

  // The sill, catching the light on top and dropping a shadow below.
  ctx.fillStyle = c.sill;
  ctx.fillRect(x - 9, y + h + 6, w + 18, 5);
  ctx.fillStyle = c.frameDark;
  ctx.fillRect(x - 9, y + h + 11, w + 18, 2);

  // A soft reflection of the room on the glass.
  const sheen = ctx.createLinearGradient(x, y, x + w, y + h);
  sheen.addColorStop(0, 'rgba(255,255,255,0.10)');
  sheen.addColorStop(0.35, 'rgba(255,255,255,0.02)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
}

/** Heavy curtains, gathered at the top, falling to the floor on both sides. */
function drawCurtains(ctx: CanvasRenderingContext2D, c: Palette) {
  const { x, y, w } = WINDOW_RECT;
  const rodY = y - 16;

  // The rod and its finials.
  ctx.fillStyle = c.brassDark;
  ctx.fillRect(x - 34, rodY, w + 68, 3);
  ctx.fillStyle = c.brass;
  ctx.fillRect(x - 34, rodY, w + 68, 1.5);
  ctx.beginPath();
  ctx.arc(x - 36, rodY + 1.5, 3, 0, TAU);
  ctx.arc(x + w + 36, rodY + 1.5, 3, 0, TAU);
  ctx.fill();

  // Each curtain is a set of vertical folds: a dark core with a lit edge.
  for (const side of [0, 1]) {
    const left = side === 0 ? x - 30 : x + w + 6;
    const width = 24;
    const bottom = 452;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, rodY, width, bottom - rodY);
    ctx.clip();
    ctx.fillStyle = c.curtain;
    ctx.fillRect(left, rodY, width, bottom - rodY);
    for (let f = 0; f < 5; f++) {
      const fx = left + 1 + f * 4.6;
      const fold = ctx.createLinearGradient(fx, 0, fx + 4.6, 0);
      fold.addColorStop(0, c.curtainDark);
      fold.addColorStop(0.45, c.curtainLight);
      fold.addColorStop(1, c.curtainDark);
      ctx.fillStyle = fold;
      ctx.fillRect(fx, rodY, 4.6, bottom - rodY);
    }
    // The curtain is gathered at the top, so it flares toward the floor.
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    ctx.beginPath();
    ctx.moveTo(left, rodY);
    ctx.lineTo(left + width, rodY);
    ctx.lineTo(left + width + 2, bottom);
    ctx.lineTo(left - 2, bottom);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}

/** A framed picture on the wall, lit from the left. */
function drawPicture(ctx: CanvasRenderingContext2D, c: Palette) {
  const x = 208, y = 96, w = 30, h = 40;
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(x + 2, y + 3, w, h);
  ctx.fillStyle = c.brassDark;
  ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = c.brass;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = '#dfe6d8';
  ctx.fillRect(x + 3, y + 3, w - 6, h - 6);
  // A little landscape: hills, a sky, a tree.
  ctx.fillStyle = '#9dbca0';
  ctx.fillRect(x + 3, y + 3, w - 6, 10);
  ctx.fillStyle = '#7ba383';
  ctx.beginPath();
  ctx.moveTo(x + 3, y + 24);
  ctx.quadraticCurveTo(x + w / 2, y + 14, x + w - 3, y + 26);
  ctx.lineTo(x + w - 3, y + h - 3);
  ctx.lineTo(x + 3, y + h - 3);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#5d8266';
  ctx.beginPath();
  ctx.moveTo(x + 11, y + 30);
  ctx.lineTo(x + 15, y + 18);
  ctx.lineTo(x + 19, y + 30);
  ctx.closePath();
  ctx.fill();
}

/** The floor: boards running toward the viewer, with a baseboard on the wall. */
function drawFloor(ctx: CanvasRenderingContext2D, c: Palette) {
  // The baseboard.
  ctx.fillStyle = c.baseboard;
  ctx.fillRect(-EXT, WALL_FLOOR, W + EXT * 2, 6);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(-EXT, WALL_FLOOR + 6, W + EXT * 2, 2);

  const gradient = ctx.createLinearGradient(0, WALL_FLOOR, 0, H);
  gradient.addColorStop(0, c.floorDark);
  gradient.addColorStop(0.4, c.floor);
  gradient.addColorStop(1, c.floorDark);
  ctx.fillStyle = gradient;
  ctx.fillRect(-EXT, WALL_FLOOR, W + EXT * 2, H - WALL_FLOOR + EXT);

  // Boards: vertical seams that spread apart as they come toward the viewer.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-EXT, WALL_FLOOR, W + EXT * 2, H - WALL_FLOOR + EXT);
  ctx.clip();
  for (let i = -34; i <= 34; i++) {
    const topX = W / 2 + i * 17;
    const bottomX = W / 2 + i * 30;
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(topX, WALL_FLOOR);
    ctx.lineTo(bottomX, H);
    ctx.stroke();
    // A lit edge on the right of each board.
    ctx.strokeStyle = 'rgba(255, 220, 170, 0.07)';
    ctx.beginPath();
    ctx.moveTo(topX + 1.5, WALL_FLOOR);
    ctx.lineTo(bottomX + 1.5, H);
    ctx.stroke();
  }
  // Horizontal joints between the boards.
  for (let row = 0; row < 3; row++) {
    const y = WALL_FLOOR + 12 + row * 16 + (row * row) * 5;
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.beginPath();
    ctx.moveTo(-EXT, y);
    ctx.lineTo(W + EXT, y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * The desk.
 *
 * A wooden desk with a drawer unit on the right, as in the reference: a top
 * seen from slightly above, a front edge, two drawers with brass pulls, and
 * tapered legs on the left. The tank stands on the top surface.
 */
function drawDesk(ctx: CanvasRenderingContext2D, c: Palette) {
  const left = 4, right = 252;

  // The visible surface of the tabletop, lit from the lamp on the left.
  const surface = ctx.createLinearGradient(0, DESK_BACK, 0, DESK_FRONT);
  surface.addColorStop(0, c.woodDark);
  surface.addColorStop(0.35, c.wood);
  surface.addColorStop(1, c.woodLight);
  ctx.fillStyle = surface;
  ctx.fillRect(left, DESK_BACK, right - left, DESK_FRONT - DESK_BACK);

  // Grain: long streaks along the length of the board.
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, DESK_BACK, right - left, DESK_FRONT - DESK_BACK);
  ctx.clip();
  for (let i = 0; i < 26; i++) {
    const gy = DESK_BACK + 1 + ((i * 7) % (DESK_FRONT - DESK_BACK - 2));
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 220, 170, 0.08)' : 'rgba(60, 34, 16, 0.10)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(left, gy);
    ctx.bezierCurveTo(left + 60, gy - 1.5, right - 60, gy + 1.5, right, gy);
    ctx.stroke();
  }
  // A joint line where two boards meet.
  ctx.strokeStyle = 'rgba(60, 34, 16, 0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(left + 96, DESK_BACK);
  ctx.lineTo(left + 96, DESK_FRONT);
  ctx.stroke();
  ctx.restore();

  // The back edge of the tabletop, where it meets the wall.
  ctx.fillStyle = 'rgba(0,0,0,0.30)';
  ctx.fillRect(left, DESK_BACK - 2, right - left, 2);

  // The front edge of the tabletop, hanging down and in shadow.
  const face = ctx.createLinearGradient(0, DESK_FRONT, 0, DESK_FACE);
  face.addColorStop(0, c.wood);
  face.addColorStop(1, c.woodDark);
  ctx.fillStyle = face;
  ctx.fillRect(left, DESK_FRONT, right - left, DESK_FACE - DESK_FRONT);

  // The drawer unit on the right: a carcass, two drawers, brass pulls.
  const unitLeft = 176, unitRight = right - 2;
  const unitBottom = 512;
  const unit = ctx.createLinearGradient(unitLeft, 0, unitRight, 0);
  unit.addColorStop(0, c.wood);
  unit.addColorStop(0.6, c.woodDark);
  unit.addColorStop(1, c.wood);
  ctx.fillStyle = unit;
  ctx.fillRect(unitLeft, DESK_FACE, unitRight - unitLeft, unitBottom - DESK_FACE);

  for (const [dy, dh] of [[DESK_FACE + 8, 30], [DESK_FACE + 44, 30]] as const) {
    // The drawer front, slightly proud of the carcass.
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.fillRect(unitLeft + 4, dy + 2, unitRight - unitLeft - 8, dh);
    const front = ctx.createLinearGradient(0, dy, 0, dy + dh);
    front.addColorStop(0, c.woodLight);
    front.addColorStop(1, c.wood);
    ctx.fillStyle = front;
    ctx.fillRect(unitLeft + 5, dy, unitRight - unitLeft - 10, dh);
    // The gap under the drawer.
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(unitLeft + 5, dy + dh - 1.5, unitRight - unitLeft - 10, 1.5);
    // A brass pull.
    ctx.fillStyle = c.brassDark;
    ctx.fillRect(unitLeft + (unitRight - unitLeft) / 2 - 6, dy + dh / 2, 12, 3);
    ctx.fillStyle = c.brass;
    ctx.fillRect(unitLeft + (unitRight - unitLeft) / 2 - 6, dy + dh / 2, 12, 1.5);
  }

  // The legs on the left, tapered, with a shadow where they meet the floor.
  for (const [lx, lw] of [[left + 6, 9], [left + 34, 8]] as const) {
    const foot = 512;
    const leg = ctx.createLinearGradient(lx, 0, lx + lw, 0);
    leg.addColorStop(0, c.woodLight);
    leg.addColorStop(0.5, c.wood);
    leg.addColorStop(1, c.woodDark);
    ctx.fillStyle = leg;
    ctx.beginPath();
    ctx.moveTo(lx, DESK_FACE);
    ctx.lineTo(lx + lw, DESK_FACE);
    ctx.lineTo(lx + lw - 2, foot);
    ctx.lineTo(lx + 2, foot);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(lx, foot, lw, 2);
  }

  // The shadow the desk casts on the floor.
  const shadow = ctx.createLinearGradient(0, 506, 0, 528);
  shadow.addColorStop(0, 'rgba(0,0,0,0.32)');
  shadow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shadow;
  ctx.fillRect(left, 506, right - left, 22);
}

/**
 * A potted plant.
 *
 * The leaves are drawn as tapered blades that curve out of the pot, each with a
 * lit edge, so the plant reads as foliage and not as a green blob.
 */
function drawPlant(
  ctx: CanvasRenderingContext2D,
  c: Palette,
  baseX: number, baseY: number,
  potWidth: number, potHeight: number,
  blades: number, length: number, spread: number,
) {
  // The pot, with a rim and a shadowed side.
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(baseX + 1, baseY + 1, potWidth / 2, potWidth / 7, 0, 0, TAU);
  ctx.fill();
  const pot = ctx.createLinearGradient(baseX - potWidth / 2, 0, baseX + potWidth / 2, 0);
  pot.addColorStop(0, c.potRim);
  pot.addColorStop(0.45, c.pot);
  pot.addColorStop(1, c.potDark);
  ctx.fillStyle = pot;
  ctx.beginPath();
  ctx.moveTo(baseX - potWidth / 2, baseY - potHeight);
  ctx.lineTo(baseX + potWidth / 2, baseY - potHeight);
  ctx.lineTo(baseX + potWidth / 2 - 3, baseY);
  ctx.lineTo(baseX - potWidth / 2 + 3, baseY);
  ctx.closePath();
  ctx.fill();
  // The rim.
  ctx.fillStyle = c.potRim;
  ctx.fillRect(baseX - potWidth / 2 - 1, baseY - potHeight - 2, potWidth + 2, 3);
  // The soil.
  ctx.fillStyle = c.soil;
  ctx.beginPath();
  ctx.ellipse(baseX, baseY - potHeight, potWidth / 2 - 2, 2.4, 0, 0, TAU);
  ctx.fill();

  // The blades.
  for (let i = 0; i < blades; i++) {
    const t = blades === 1 ? 0.5 : i / (blades - 1);
    const angle = -Math.PI / 2 + (t - 0.5) * spread;
    const bladeLength = length * (0.72 + ((i * 13) % 7) / 14);
    const tipX = baseX + Math.cos(angle) * bladeLength;
    const tipY = baseY - potHeight + Math.sin(angle) * bladeLength;
    const controlX = baseX + Math.cos(angle) * bladeLength * 0.55;
    const controlY = baseY - potHeight + Math.sin(angle) * bladeLength * 0.55 - bladeLength * 0.18;

    ctx.strokeStyle = c.leaf;
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(baseX, baseY - potHeight);
    ctx.quadraticCurveTo(controlX, controlY, tipX, tipY);
    ctx.stroke();
    // The lit edge on one side of the blade.
    ctx.strokeStyle = c.leafLight;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(baseX, baseY - potHeight);
    ctx.quadraticCurveTo(controlX, controlY - 0.8, tipX, tipY);
    ctx.stroke();
  }
}

/**
 * The lamp.
 *
 * A table lamp with a fabric shade, the only warm light in the room. The glow
 * is drawn as soft rings so it reads as light rather than as a shape.
 */
function drawLamp(ctx: CanvasRenderingContext2D, c: Palette) {
  const baseY = LAMP_Y;

  // The pool of light on the wall and on the desk.
  for (let i = 6; i > 0; i--) {
    const radius = 16 + i * 9;
    const glow = ctx.createRadialGradient(LAMP_X + 4, baseY - 44, 1, LAMP_X + 4, baseY - 44, radius);
    glow.addColorStop(0, c.glow + (0.10 - i * 0.008).toFixed(3) + ')');
    glow.addColorStop(1, c.glow + '0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(LAMP_X + 4, baseY - 44, radius, radius * 1.05, 0, 0, TAU);
    ctx.fill();
  }

  // The base: a dark disc with a lit top edge.
  ctx.fillStyle = c.brassDark;
  ctx.beginPath();
  ctx.ellipse(LAMP_X + 4, baseY - 1, 10, 3, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = c.brass;
  ctx.beginPath();
  ctx.ellipse(LAMP_X + 4, baseY - 2.5, 8, 2.4, 0, 0, TAU);
  ctx.fill();

  // The stem.
  const stem = ctx.createLinearGradient(LAMP_X + 2, 0, LAMP_X + 7, 0);
  stem.addColorStop(0, c.brass);
  stem.addColorStop(1, c.brassDark);
  ctx.fillStyle = stem;
  ctx.fillRect(LAMP_X + 2, baseY - 40, 4, 38);

  // The shade: a trapezoid, glowing from inside.
  const shade = ctx.createLinearGradient(LAMP_X - 12, 0, LAMP_X + 22, 0);
  shade.addColorStop(0, c.shade);
  shade.addColorStop(0.55, c.shadeDark);
  shade.addColorStop(1, c.shade);
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(LAMP_X - 12, baseY - 38);
  ctx.lineTo(LAMP_X + 20, baseY - 38);
  ctx.lineTo(LAMP_X + 15, baseY - 62);
  ctx.lineTo(LAMP_X - 7, baseY - 62);
  ctx.closePath();
  ctx.fill();
  // The lit rim at the bottom of the shade.
  ctx.fillStyle = c.shade;
  ctx.fillRect(LAMP_X - 12, baseY - 40, 32, 2.5);
  // The bright band where the bulb shows under the shade.
  ctx.fillStyle = 'rgba(255, 244, 214, 0.75)';
  ctx.fillRect(LAMP_X - 10, baseY - 38, 28, 2);
}

/** A book and a mug on the desk, to the right of the tank. */
function drawDeskProps(ctx: CanvasRenderingContext2D) {
  // A closed book, lying flat.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(40, DESK_BACK + 8, 30, 5);
  ctx.fillStyle = '#6f7f63';
  ctx.fillRect(39, DESK_BACK + 4, 30, 5);
  ctx.fillStyle = '#8fa383';
  ctx.fillRect(39, DESK_BACK + 3, 30, 2);
  ctx.fillStyle = '#d8cfb8';
  ctx.fillRect(42, DESK_BACK + 3, 24, 1);

  // A mug with a handle.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(74, DESK_BACK + 9, 12, 4);
  ctx.fillStyle = '#ded5c2';
  ctx.fillRect(73, DESK_BACK - 6, 11, 15);
  ctx.strokeStyle = '#ded5c2';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(85, DESK_BACK + 1, 3.5, -Math.PI / 2, Math.PI / 2);
  ctx.stroke();
  // The coffee inside.
  ctx.fillStyle = '#4a3324';
  ctx.beginPath();
  ctx.ellipse(78.5, DESK_BACK - 6, 5, 1.6, 0, 0, TAU);
  ctx.fill();
}

/** The shadow the tank casts on the desk, so it does not float. */
function drawTankShadow(ctx: CanvasRenderingContext2D) {
  for (let layer = 4; layer > 0; layer--) {
    ctx.fillStyle = 'rgba(10, 20, 18, ' + (0.05 * layer).toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(TANK_CENTER, 447, 30 + layer * 5, 2.5 + layer * 1.5, 0, 0, TAU);
    ctx.fill();
  }
}

/**
 * The scene, painted in one pass.
 *
 * The order is the depth order: wall, window, curtains, picture, floor, desk,
 * the things on the desk, the plants, the lamp, and last the grain over
 * everything, so the noise sits on top of every surface like paint.
 */
function paintRoom(ctx: CanvasRenderingContext2D, c: Palette, grain: HTMLCanvasElement) {
  drawWall(ctx, c);
  drawWindow(ctx, c);
  drawCurtains(ctx, c);
  drawPicture(ctx, c);
  drawFloor(ctx, c);

  // The big fern on the floor, left of the desk.
  drawPlant(ctx, c, 30, 528, 30, 22, 11, 40, 2.5);

  drawDesk(ctx, c);

  // The small plant on the desk, left of the tank.
  drawPlant(ctx, c, 90, 444, 17, 12, 7, 19, 1.9);

  drawDeskProps(ctx);
  drawTankShadow(ctx);
  drawLamp(ctx, c);

  // The grain, over everything.
  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.globalCompositeOperation = 'overlay';
  const pattern = ctx.createPattern(grain, 'repeat');
  if (pattern) {
    ctx.fillStyle = pattern;
    ctx.fillRect(-EXT, -EXT, W + EXT * 2, H + EXT * 2);
  }
  ctx.restore();
}

/**
 * Publish the room's geometry to the scene.
 *
 * The canvas is painted in logical units and stretched to the viewport with
 * object-fit: cover, so a logical point maps to the viewport in a way that
 * depends on the viewport's shape. Everything that is DOM and has to sit on
 * the wood - the tank, the food packet, the lamp's glow - needs those mapped
 * coordinates, so the room hands them out as CSS variables.
 *
 * Without this, the tank and the desk are two independent guesses that happen
 * to agree on one screen size and disagree on every other.
 */
function publishGeometry(host: HTMLElement) {
  const canvas = host.querySelector('canvas');
  if (!canvas) return;
  const box = canvas.getBoundingClientRect();
  if (!box.width || !box.height) return;

  // The canvas is the size of the screen, and the room is painted inside it.
  // The logical grid is scaled to fit the height, so the desk always lands at
  // the same height on the screen, and the wall and the desk are painted past
  // the grid's edges so they reach the sides of a wide screen.
  const scale = box.height / H;
  const offsetX = (box.width - W * scale) / 2;

  const toPercentX = (x: number) => ((x * scale + offsetX) / box.width) * 100;
  const toPercentY = (y: number) => (y * scale / box.height) * 100;

  const style = host.style;
  style.setProperty('--room-scale', String(scale));
  // The room's own rectangle inside the viewport. The food packet belongs to
  // the room, so it is placed inside the painting and not inside the whole
  // page: on a wide screen the painting is a narrow column in the middle, and
  // a packet placed by page percentage would land far away from the tank.
  style.setProperty('--room-left', (offsetX / box.width * 100).toFixed(3) + '%');
  style.setProperty('--room-width', (W * scale / box.width * 100).toFixed(3) + '%');

  // The desk line is measured from the bottom, because that is how the packet
  // anchors itself to the wood. The tank's box is measured from the top left,
  // because that is how a box is positioned.
  style.setProperty('--desk-line', (100 - toPercentY(DESK_SURFACE * H)).toFixed(3) + '%');
  style.setProperty('--desk-y', toPercentY(DESK_SURFACE * H).toFixed(3) + '%');

  const tankLeft = toPercentX(TANK_BOX.x);
  const tankRight = toPercentX(TANK_BOX.x + TANK_BOX.w);
  const tankTop = toPercentY(TANK_BOX.y);
  const tankBottom = toPercentY(TANK_BOX.y + TANK_BOX.h);
  style.setProperty('--tank-left', tankLeft.toFixed(3) + '%');
  style.setProperty('--tank-width', (tankRight - tankLeft).toFixed(3) + '%');
  style.setProperty('--tank-top', tankTop.toFixed(3) + '%');
  style.setProperty('--tank-height', (tankBottom - tankTop).toFixed(3) + '%');

  // The lamp's glow, so the CSS light sits on the lamp the canvas drew.
  style.setProperty('--lamp-left', toPercentX(LAMP_X).toFixed(3) + '%');
  style.setProperty('--lamp-top', toPercentY(LAMP_Y - 44).toFixed(3) + '%');
  style.setProperty('--lamp-size', (70 * scale).toFixed(2) + 'px');
}

export function PixelRoom({ day }: { day: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const palette = useRef(day ? DAY : NIGHT);

  useEffect(() => { palette.current = day ? DAY : NIGHT; }, [day]);

  /**
   * Paint the room at the screen's size.
   *
   * The canvas covers the screen at device resolution, and the room is painted
   * inside it at the logical scale. Painting at device resolution means the
   * rain and the grain stay sharp on a phone.
   */
  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const host = canvas.parentElement;
    const box = host?.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(1, Math.round((box?.width ?? W) * ratio));
    const height = Math.max(1, Math.round((box?.height ?? H) * ratio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    const scale = height / H;
    const offsetX = (width - W * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, offsetX, 0);

    paintRoom(ctx, palette.current, noiseTile());
  }, []);

  useEffect(() => { paint(); }, [day, paint]);

  // The room has to be repainted and its geometry republished whenever the
  // viewport changes shape, so the tank keeps standing on the desk on a phone,
  // a tablet and a desktop.
  useEffect(() => {
    const host = canvasRef.current?.parentElement;
    if (!host) return;

    const update = () => { paint(); publishGeometry(host); };
    update();

    const observer = new ResizeObserver(update);
    observer.observe(host);
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, [paint]);

  return (
    <canvas
      ref={canvasRef}
      width={W}
      height={H}
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: 0,
        display: 'block',
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
      }}
    />
  );
}
