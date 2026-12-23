// A Cat Secretly Running a Christmas Bakery — original picture entry.
// Pure Node 22 standard library only: a small software renderer draws a warm
// storybook illustration and writes it to /output/entry.png (1024x1024 PNG).
// No network, no external files, no dependencies.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

// ---------------------------------------------------------------- PNG out
const CRC_TABLE: Uint32Array = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td), 0);
  return Buffer.concat([len, td, crc]);
}

function encodePng(w: number, h: number, rgba: Uint8ClampedArray): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 4)] = 0; // filter none
    raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (1 + w * 4) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- Canvas
// Drawn at 2x supersampling, then box-downsampled to 1024x1024.
const SS = 2;
const W = 1024;
const H = 1024;
const CW = W * SS;
const CH = H * SS;

type RGBA = [number, number, number, number];

class Canvas {
  data = new Uint8ClampedArray(CW * CH * 4);
  constructor() {
    this.data.fill(255);
  }
  blend(x: number, y: number, c: RGBA): void {
    if (x < 0 || y < 0 || x >= CW || y >= CH) return;
    const i = (y * CW + x) * 4;
    const a = c[3] / 255;
    if (a >= 1) {
      this.data[i] = c[0];
      this.data[i + 1] = c[1];
      this.data[i + 2] = c[2];
      this.data[i + 3] = 255;
      return;
    }
    const ia = 1 - a;
    this.data[i] = Math.round(c[0] * a + this.data[i] * ia);
    this.data[i + 1] = Math.round(c[1] * a + this.data[i + 1] * ia);
    this.data[i + 2] = Math.round(c[2] * a + this.data[i + 2] * ia);
    this.data[i + 3] = 255;
  }
  // Coordinates in 1024-space.
  rect(x: number, y: number, w: number, h: number, c: RGBA): void {
    const x0 = Math.max(0, Math.floor(x * SS));
    const y0 = Math.max(0, Math.floor(y * SS));
    const x1 = Math.min(CW, Math.ceil((x + w) * SS));
    const y1 = Math.min(CH, Math.ceil((y + h) * SS));
    for (let yy = y0; yy < y1; yy++)
      for (let xx = x0; xx < x1; xx++) this.blend(xx, yy, c);
  }
  ellipse(cx: number, cy: number, rx: number, ry: number, c: RGBA): void {
    const x0 = Math.max(0, Math.floor((cx - rx) * SS));
    const y0 = Math.max(0, Math.floor((cy - ry) * SS));
    const x1 = Math.min(CW, Math.ceil((cx + rx) * SS));
    const y1 = Math.min(CH, Math.ceil((cy + ry) * SS));
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        const dx = (xx / SS - cx) / rx;
        const dy = (yy / SS - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.blend(xx, yy, c);
      }
    }
  }
  circle(cx: number, cy: number, r: number, c: RGBA): void {
    this.ellipse(cx, cy, r, r, c);
  }
  poly(pts: [number, number][], c: RGBA): void {
    // Scanline fill.
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of pts) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const y0 = Math.max(0, Math.floor(minY * SS));
    const y1 = Math.min(CH - 1, Math.ceil(maxY * SS));
    for (let yy = y0; yy <= y1; yy++) {
      const y = yy / SS;
      const xs: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const [x1, y1p] = pts[i];
        const [x2, y2p] = pts[(i + 1) % pts.length];
        if ((y1p <= y && y2p > y) || (y2p <= y && y1p > y)) {
          xs.push(x1 + ((y - y1p) / (y2p - y1p)) * (x2 - x1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const xa = Math.max(0, Math.floor(xs[k] * SS));
        const xb = Math.min(CW - 1, Math.ceil(xs[k + 1] * SS));
        for (let xx = xa; xx <= xb; xx++) this.blend(xx, yy, c);
      }
    }
  }
  roundRect(x: number, y: number, w: number, h: number, r: number, c: RGBA): void {
    this.rect(x + r, y, w - 2 * r, h, c);
    this.rect(x, y + r, w, h - 2 * r, c);
    this.circle(x + r, y + r, r, c);
    this.circle(x + w - r, y + r, r, c);
    this.circle(x + r, y + h - r, r, c);
    this.circle(x + w - r, y + h - r, r, c);
  }
  // Thick line with round caps, drawn as a chain of circles.
  line(x1: number, y1: number, x2: number, y2: number, width: number, c: RGBA): void {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(len * SS));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      this.circle(x1 + dx * t, y1 + dy * t, width / 2, c);
    }
  }
  // Thick polyline through points.
  path(pts: [number, number][], width: number, c: RGBA): void {
    for (let i = 0; i + 1 < pts.length; i++) {
      this.line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], width, c);
    }
  }
  // Vertical gradient band.
  vgrad(x: number, y: number, w: number, h: number, top: RGBA, bot: RGBA): void {
    const rows = Math.ceil(h);
    for (let i = 0; i < rows; i++) {
      const t = i / Math.max(1, rows - 1);
      const c: RGBA = [
        Math.round(top[0] + (bot[0] - top[0]) * t),
        Math.round(top[1] + (bot[1] - top[1]) * t),
        Math.round(top[2] + (bot[2] - top[2]) * t),
        255,
      ];
      this.rect(x, y + i, w, 1.2, c);
    }
  }
  // Soft radial glow.
  glow(cx: number, cy: number, r: number, c: RGBA, steps = 14): void {
    for (let i = steps; i >= 1; i--) {
      const t = i / steps;
      this.circle(cx, cy, r * t, [c[0], c[1], c[2], Math.round(c[3] * (1 - t) * 0.55)]);
    }
  }
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

// Deterministic pseudo-random for snow / flour speckles.
let seed = 20261223;
function rnd(): number {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x7fffffff;
}

// ---------------------------------------------------------------- 5x7 font
// Each glyph: 7 rows of 5 bits, top row first.
const FONT: Record<string, number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e],
  C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e],
  E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f],
  F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f],
  H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11],
  I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11],
  L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11],
  N: [0x11, 0x19, 0x15, 0x13, 0x11, 0x11, 0x11],
  O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10],
  R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e],
  T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04],
  U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x1b, 0x11],
  Y: [0x11, 0x11, 0x0a, 0x04, 0x04, 0x04, 0x04],
  "'": [0x04, 0x04, 0x08, 0x00, 0x00, 0x00, 0x00],
  "!": [0x04, 0x04, 0x04, 0x04, 0x04, 0x00, 0x04],
  ".": [0x00, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x0c],
  "-": [0x00, 0x00, 0x00, 0x0e, 0x00, 0x00, 0x00],
  " ": [0, 0, 0, 0, 0, 0, 0],
};

function textWidth(s: string, scale: number): number {
  return s.length * 6 * scale - scale;
}

function drawText(cv: Canvas, s: string, x: number, y: number, scale: number, c: RGBA): void {
  let cx = x;
  for (const ch of s) {
    const g = FONT[ch] ?? FONT[" "];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if ((g[row] >> (4 - col)) & 1) {
          cv.rect(cx + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
    cx += 6 * scale;
  }
}

function drawTextCentered(cv: Canvas, s: string, cx: number, y: number, scale: number, c: RGBA): void {
  drawText(cv, s, cx - textWidth(s, scale) / 2, y, scale, c);
}

// ---------------------------------------------------------------- Palette
const C = {
  wallTop: [250, 226, 186, 255] as RGBA,
  wallBot: [232, 196, 148, 255] as RGBA,
  wood: [146, 96, 52, 255] as RGBA,
  woodDark: [110, 70, 36, 255] as RGBA,
  woodLight: [186, 132, 74, 255] as RGBA,
  floorTop: [168, 116, 62, 255] as RGBA,
  floorBot: [120, 80, 40, 255] as RGBA,
  night: [43, 58, 94, 255] as RGBA,
  nightLight: [74, 96, 138, 255] as RGBA,
  snow: [240, 246, 252, 255] as RGBA,
  cat: [232, 145, 58, 255] as RGBA,
  catDark: [198, 110, 28, 255] as RGBA,
  catLight: [248, 184, 96, 255] as RGBA,
  cream: [255, 248, 230, 255] as RGBA,
  white: [255, 255, 255, 255] as RGBA,
  pink: [244, 164, 164, 255] as RGBA,
  red: [178, 44, 38, 255] as RGBA,
  green: [46, 110, 58, 255] as RGBA,
  greenLight: [74, 148, 84, 255] as RGBA,
  gold: [232, 178, 60, 255] as RGBA,
  oven: [58, 50, 48, 255] as RGBA,
  glow: [255, 154, 60, 255] as RGBA,
  board: [52, 66, 58, 255] as RGBA,
  chalk: [245, 240, 214, 255] as RGBA,
  ginger: [150, 94, 44, 255] as RGBA,
  icing: [255, 250, 240, 255] as RGBA,
  flour: [255, 252, 244, 255] as RGBA,
};

// ---------------------------------------------------------------- Room
function drawRoom(cv: Canvas): void {
  // Warm wall and wooden floor.
  cv.vgrad(0, 0, W, 800, C.wallTop, C.wallBot);
  cv.vgrad(0, 800, W, 224, C.floorTop, C.floorBot);
  // Floor planks.
  for (let i = 0; i < 7; i++) {
    const y = 800 + i * 32;
    cv.line(0, y, W, y, 3, [96, 62, 30, 255]);
  }
  for (let i = 0; i < 9; i++) {
    const x = 60 + i * 118 + (i % 2) * 50;
    cv.line(x, 800, x - 24, 1024, 2, [96, 62, 30, 160]);
  }
  // Baseboard.
  cv.rect(0, 782, W, 20, C.woodDark);

  // ---- Snowy window, top left.
  cv.roundRect(58, 66, 250, 262, 10, C.woodDark);
  cv.rect(72, 80, 222, 234, C.night);
  // Moon and glow.
  cv.glow(250, 130, 46, [255, 244, 200, 255]);
  cv.circle(250, 130, 26, [255, 246, 214, 255]);
  cv.circle(242, 124, 7, [232, 220, 180, 255]);
  cv.circle(258, 140, 5, [232, 220, 180, 255]);
  // Snowflakes.
  for (let i = 0; i < 26; i++) {
    const x = 84 + rnd() * 198;
    const y = 92 + rnd() * 200;
    const r = 2 + rnd() * 3.5;
    cv.circle(x, y, r, [255, 255, 255, 220]);
  }
  // Distant rooftops in snow.
  cv.poly([[72, 314], [150, 250], [228, 314]], [210, 224, 240, 255]);
  cv.poly([[150, 314], [240, 262], [294, 314]], [190, 206, 226, 255]);
  cv.poly([[72, 314], [294, 314], [294, 296], [72, 296]], C.snow);
  // Window cross bars and sill.
  cv.rect(176, 80, 14, 234, C.woodDark);
  cv.rect(72, 190, 222, 14, C.woodDark);
  cv.roundRect(48, 314, 270, 22, 8, C.wood);
  cv.roundRect(48, 314, 270, 10, 8, C.snow);
  // Frosty corners.
  cv.circle(92, 100, 16, [255, 255, 255, 90]);
  cv.circle(278, 296, 14, [255, 255, 255, 90]);

  // ---- String lights across the top.
  const wire: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const x = 20 + t * 984;
    const y = 34 + Math.sin(t * Math.PI) * 46;
    wire.push([x, y]);
  }
  cv.path(wire, 4, [90, 58, 30, 255]);
  const bulbCols: RGBA[] = [
    [232, 64, 52, 255],
    [232, 178, 60, 255],
    [74, 148, 84, 255],
    [80, 140, 220, 255],
  ];
  for (let i = 1; i < 40; i += 2) {
    const [x, y] = wire[i];
    const col = bulbCols[(i / 2) % 4 | 0];
    cv.glow(x, y + 12, 16, [col[0], col[1], col[2], 160]);
    cv.circle(x, y + 12, 7, col);
    cv.circle(x - 2, y + 10, 2.5, [255, 255, 255, 200]);
  }

  // ---- Christmas wreath, top right.
  const wx = 872;
  const wy = 210;
  cv.glow(wx, wy, 110, [74, 148, 84, 90]);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const r = 62 + (i % 3) * 6;
    cv.circle(wx + Math.cos(a) * r, wy + Math.sin(a) * r, 15, i % 2 ? C.green : C.greenLight);
  }
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.3;
    cv.circle(wx + Math.cos(a) * 62, wy + Math.sin(a) * 62, 6, C.red);
  }
  // Bow at the bottom of the wreath.
  cv.poly([[wx - 26, wy + 62], [wx, wy + 44], [wx + 26, wy + 62], [wx, wy + 78]], C.red);
  cv.circle(wx, wy + 60, 10, [200, 60, 52, 255]);
}

// ---------------------------------------------------------------- Bakes
function gingerbreadMan(cv: Canvas, x: number, y: number, s: number): void {
  // s = overall height.
  const u = s / 46;
  cv.circle(x, y - 15 * u, 7 * u, C.ginger);
  cv.ellipse(x, y + 4 * u, 9 * u, 11 * u, C.ginger);
  cv.line(x - 8 * u, y - 2 * u, x - 15 * u, y + 8 * u, 5 * u, C.ginger);
  cv.line(x + 8 * u, y - 2 * u, x + 15 * u, y + 8 * u, 5 * u, C.ginger);
  cv.line(x - 5 * u, y + 12 * u, x - 8 * u, y + 20 * u, 5 * u, C.ginger);
  cv.line(x + 5 * u, y + 12 * u, x + 8 * u, y + 20 * u, 5 * u, C.ginger);
  // Icing dots and smile.
  cv.circle(x - 3 * u, y - 17 * u, 1.6 * u, C.icing);
  cv.circle(x + 3 * u, y - 17 * u, 1.6 * u, C.icing);
  cv.circle(x, y - 6 * u, 1.6 * u, C.icing);
  cv.circle(x, y + 2 * u, 1.6 * u, C.icing);
  cv.circle(x, y + 9 * u, 1.6 * u, C.icing);
}

function mincePie(cv: Canvas, x: number, y: number, s: number): void {
  const u = s / 30;
  cv.ellipse(x, y, 13 * u, 8 * u, [176, 118, 58, 255]);
  cv.ellipse(x, y - 3 * u, 13 * u, 6 * u, [214, 158, 88, 255]);
  // Star on top.
  cv.poly(
    [
      [x, y - 12 * u],
      [x + 3 * u, y - 5 * u],
      [x + 10 * u, y - 5 * u],
      [x + 4.5 * u, y - 1 * u],
      [x + 6 * u, y + 6 * u],
      [x, y + 2 * u],
      [x - 6 * u, y + 6 * u],
      [x - 4.5 * u, y - 1 * u],
      [x - 10 * u, y - 5 * u],
      [x - 3 * u, y - 5 * u],
    ],
    C.gold
  );
}

function candyCane(cv: Canvas, x: number, y: number, h: number, tilt: number): void {
  const segs = 7;
  for (let i = 0; i < segs; i++) {
    const t = i / segs;
    const yy = y + h * t;
    const xx = x + tilt * t;
    cv.circle(xx, yy, 5, i % 2 ? C.white : C.red);
  }
  cv.circle(x + tilt, y, 6, C.red);
  cv.circle(x + tilt + 8, y + 4, 5, C.white);
}

function drawShelves(cv: Canvas): void {
  // Two wooden shelves on the right wall, loaded with holiday bakes.
  for (const sy of [392, 540]) {
    cv.roundRect(706, sy, 288, 18, 6, C.wood);
    cv.rect(716, sy + 18, 10, 26, C.woodDark);
    cv.rect(974, sy + 18, 10, 26, C.woodDark);
  }
  // Top shelf: gingerbread men, mince pies, jam jar.
  gingerbreadMan(cv, 760, 372, 52);
  gingerbreadMan(cv, 812, 374, 46);
  mincePie(cv, 880, 384, 30);
  mincePie(cv, 924, 384, 30);
  // Jam jar.
  cv.roundRect(946, 336, 40, 56, 8, [220, 232, 238, 200]);
  cv.roundRect(950, 352, 32, 36, 6, [178, 44, 52, 255]);
  cv.rect(946, 330, 40, 10, C.gold);
  // Bottom shelf: yule log, candy canes, cookie stack.
  cv.roundRect(726, 500, 92, 40, 18, [120, 74, 40, 255]);
  cv.ellipse(726, 520, 16, 20, [96, 58, 30, 255]);
  cv.ellipse(726, 520, 9, 12, [232, 196, 150, 255]);
  cv.poly([[740, 502], [800, 502], [800, 512], [740, 512]], C.icing);
  candyCane(cv, 850, 470, 66, -8);
  candyCane(cv, 872, 470, 66, 6);
  for (let i = 0; i < 4; i++) {
    cv.ellipse(930, 532 - i * 7, 22, 7, i % 2 ? [196, 138, 72, 255] : [222, 168, 100, 255]);
    cv.circle(930, 532 - i * 7, 3, [90, 52, 24, 255]);
  }
  // Hanging garland under the bottom shelf.
  for (let i = 0; i < 14; i++) {
    const x = 716 + i * 19;
    const y = 566 + Math.sin((i / 13) * Math.PI) * 10;
    cv.circle(x, y, 6, i % 2 ? C.greenLight : C.green);
    if (i % 4 === 1) cv.circle(x, y + 2, 4, C.red);
  }
}

// ---------------------------------------------------------------- Oven
function drawOven(cv: Canvas): void {
  // Big oven on the left, door glowing warm, tray of cookies on top.
  cv.glow(195, 700, 190, C.glow, 16);
  cv.roundRect(66, 560, 260, 330, 14, C.oven);
  cv.roundRect(66, 560, 260, 26, 14, [74, 64, 60, 255]);
  // Control knobs.
  for (let i = 0; i < 3; i++) {
    cv.circle(110 + i * 44, 573, 8, [200, 200, 200, 255]);
    cv.line(110 + i * 44, 573, 110 + i * 44 + 5, 573 - 5, 3, C.oven);
  }
  // Glowing oven window.
  cv.roundRect(96, 606, 200, 150, 10, [30, 24, 22, 255]);
  cv.vgrad(104, 614, 184, 134, [255, 196, 90, 255], [232, 110, 30, 255]);
  // Rack bars and a rising loaf silhouette inside the glow.
  cv.line(104, 660, 288, 660, 4, [120, 60, 20, 255]);
  cv.line(104, 706, 288, 706, 4, [120, 60, 20, 255]);
  cv.ellipse(196, 640, 52, 22, [150, 84, 36, 255]);
  cv.ellipse(196, 632, 40, 16, [176, 108, 50, 255]);
  // Oven handle and door seam.
  cv.roundRect(88, 590, 216, 12, 6, [120, 116, 112, 255]);
  cv.rect(96, 768, 200, 6, [30, 24, 22, 255]);
  // Cookie tray on top, with fresh cookies and steam.
  cv.roundRect(84, 528, 224, 16, 6, [90, 88, 84, 255]);
  for (let i = 0; i < 5; i++) {
    const x = 108 + i * 42;
    cv.circle(x, 524, 13, [196, 138, 72, 255]);
    cv.circle(x - 4, 522, 2.5, [90, 52, 24, 255]);
    cv.circle(x + 4, 526, 2.5, [90, 52, 24, 255]);
  }
  for (let i = 0; i < 3; i++) {
    const x = 130 + i * 60;
    cv.path(
      [[x, 510], [x + 8, 492], [x - 4, 474], [x + 6, 456]],
      5,
      [255, 255, 255, 120]
    );
  }
  // Small paper notice stuck on the oven: "GONE FOR MILK".
  cv.poly([[300, 640], [344, 632], [350, 676], [306, 684]], [255, 250, 220, 255]);
  cv.circle(322, 640, 4, C.red);
  drawText(cv, "GONE", 308, 650, 1.6, [60, 50, 40, 255]);
  drawText(cv, "FOR", 314, 660, 1.6, [60, 50, 40, 255]);
  drawText(cv, "MILK", 310, 670, 1.6, [60, 50, 40, 255]);
}

// ---------------------------------------------------------------- Counter
function drawCounter(cv: Canvas): void {
  // Long wooden counter across the bottom, where the cat works.
  cv.roundRect(300, 742, 700, 34, 8, C.woodLight);
  cv.rect(300, 742, 700, 10, [210, 158, 96, 255]);
  cv.rect(308, 776, 684, 168, C.wood);
  for (let i = 0; i < 5; i++) {
    cv.line(308 + i * 140, 776, 308 + i * 140, 944, 3, C.woodDark);
  }
  // Flour dusting on the counter top.
  for (let i = 0; i < 40; i++) {
    const x = 320 + rnd() * 660;
    const y = 744 + rnd() * 26;
    cv.circle(x, y, 2 + rnd() * 4, [255, 252, 244, 150]);
  }
  // Dough, rolling pin, bowl, cookie tray on the counter.
  cv.ellipse(880, 736, 46, 14, [240, 214, 170, 255]);
  cv.ellipse(880, 732, 40, 11, [248, 226, 188, 255]);
  // Rolling pin under the cat's left paw, clearly visible on the counter.
  cv.line(330, 752, 470, 740, 16, [196, 140, 80, 255]);
  cv.circle(324, 753, 9, C.woodDark);
  cv.circle(476, 739, 9, C.woodDark);
  // Mixing bowl with dough.
  cv.ellipse(700, 720, 42, 26, [178, 44, 38, 255]);
  cv.ellipse(700, 712, 42, 18, [214, 158, 88, 255]);
  cv.ellipse(700, 710, 30, 10, [248, 226, 188, 255]);
  // Tray of gingerbread on the counter.
  cv.roundRect(760, 728, 130, 12, 4, [90, 88, 84, 255]);
  gingerbreadMan(cv, 790, 722, 34);
  gingerbreadMan(cv, 826, 722, 34);
  mincePie(cv, 868, 726, 22);
  // Flour sack at the right end.
  cv.poly([[930, 742], [986, 742], [978, 668], [938, 668]], [232, 220, 196, 255]);
  cv.poly([[938, 668], [978, 668], [970, 652], [946, 652]], [214, 200, 172, 255]);
  drawText(cv, "FLOUR", 936, 700, 2, [120, 96, 66, 255]);
  // Paw prints in the flour on the counter.
  for (const [px, py] of [[640, 752], [660, 758], [620, 760]] as [number, number][]) {
    cv.ellipse(px, py, 7, 5, [255, 252, 244, 200]);
    cv.circle(px - 5, py - 6, 2, [255, 252, 244, 200]);
    cv.circle(px, py - 7, 2, [255, 252, 244, 200]);
    cv.circle(px + 5, py - 6, 2, [255, 252, 244, 200]);
  }
}

// ---------------------------------------------------------------- The cat
function drawCat(cv: Canvas): void {
  const cx = 520;
  // Tail curling up beside the body, clear of the bowl and the counter.
  cv.path(
    [
      [648, 664],
      [700, 622],
      [716, 552],
      [700, 492],
      [664, 464],
    ],
    34,
    C.cat
  );
  cv.path(
    [
      [700, 492],
      [664, 464],
    ],
    34,
    C.catLight
  );
  // Tail stripes.
  for (const [tx, ty] of [[700, 622], [712, 556], [700, 500]] as [number, number][]) {
    cv.line(tx - 15, ty - 6, tx + 15, ty + 6, 10, C.catDark);
  }

  // Body: standing on hind legs behind the counter.
  cv.ellipse(cx, 640, 118, 150, C.cat);
  // Belly patch.
  cv.ellipse(cx, 668, 74, 112, C.catLight);
  // Body stripes.
  for (const [sx, sy] of [[430, 580], [612, 580], [424, 640], [618, 640]] as [number, number][]) {
    cv.line(sx, sy - 12, sx + 16, sy + 12, 9, C.catDark);
  }

  // Apron: white, with red trim and a pocket holding a candy cane.
  cv.poly(
    [
      [cx - 88, 560],
      [cx + 88, 560],
      [cx + 104, 760],
      [cx - 104, 760],
    ],
    C.cream
  );
  cv.line(cx - 88, 560, cx + 88, 560, 6, C.red);
  cv.line(cx - 104, 760, cx + 104, 760, 6, C.red);
  // Apron straps over the shoulders.
  cv.line(cx - 62, 560, cx - 46, 506, 12, C.cream);
  cv.line(cx + 62, 560, cx + 46, 506, 12, C.cream);
  // Pocket and candy cane.
  cv.roundRect(cx - 34, 660, 68, 52, 8, [240, 232, 210, 255]);
  cv.line(cx + 18, 668, cx + 30, 620, 8, C.red);
  cv.line(cx + 18, 668, cx + 30, 620, 4, C.white);
  // Red bow tie at the neck.
  cv.poly([[cx - 22, 520], [cx, 506], [cx + 22, 520], [cx, 534]], C.red);
  cv.circle(cx, 520, 8, [200, 60, 52, 255]);

  // Left arm reaching down to the rolling pin on the counter.
  cv.path([[cx - 108, 580], [cx - 140, 660], [cx - 118, 726]], 30, C.cat);
  cv.circle(cx - 118, 732, 20, C.cat);
  // Flour on the paw.
  cv.circle(cx - 122, 728, 8, C.flour);
  cv.circle(cx - 110, 736, 6, C.flour);

  // Right arm raised, holding a wooden spoon, caught mid-stir.
  cv.path([[cx + 108, 580], [cx + 168, 520], [cx + 196, 452]], 30, C.cat);
  cv.circle(cx + 198, 448, 20, C.cat);
  // Wooden spoon, held high.
  cv.line(cx + 198, 448, cx + 238, 392, 12, [176, 128, 72, 255]);
  cv.ellipse(cx + 244, 384, 15, 19, [196, 140, 80, 255]);
  // A blob of dough on the spoon.
  cv.circle(cx + 246, 392, 11, [248, 226, 188, 255]);

  // ---- Head.
  const hy = 430;
  // Ears.
  cv.poly([[cx - 78, 392], [cx - 92, 318], [cx - 28, 366]], C.cat);
  cv.poly([[cx + 78, 392], [cx + 92, 318], [cx + 28, 366]], C.cat);
  cv.poly([[cx - 70, 382], [cx - 78, 340], [cx - 40, 366]], C.pink);
  cv.poly([[cx + 70, 382], [cx + 78, 340], [cx + 40, 366]], C.pink);
  // Head and cheeks.
  cv.circle(cx, hy, 102, C.cat);
  cv.ellipse(cx - 52, hy + 52, 42, 30, C.catLight);
  cv.ellipse(cx + 52, hy + 52, 42, 30, C.catLight);
  // Forehead stripes.
  cv.line(cx - 40, hy - 88, cx - 30, hy - 58, 9, C.catDark);
  cv.line(cx, hy - 96, cx, hy - 62, 9, C.catDark);
  cv.line(cx + 40, hy - 88, cx + 30, hy - 58, 9, C.catDark);
  // Wide, caught-in-the-act eyes looking at the viewer.
  for (const ex of [cx - 42, cx + 42]) {
    cv.circle(ex, hy - 8, 26, C.white);
    cv.circle(ex, hy - 8, 15, [74, 140, 74, 255]);
    cv.circle(ex, hy - 8, 8, [20, 30, 20, 255]);
    cv.circle(ex - 5, hy - 14, 5, C.white);
  }
  // Raised eyebrows — the "you weren't supposed to see this" look.
  cv.line(cx - 66, hy - 52, cx - 20, hy - 58, 6, C.catDark);
  cv.line(cx + 20, hy - 58, cx + 66, hy - 52, 6, C.catDark);
  // Pink nose with a flour dot, and a surprised little "o" mouth.
  cv.poly([[cx - 14, hy + 22], [cx + 14, hy + 22], [cx, hy + 40]], [232, 110, 110, 255]);
  cv.circle(cx - 6, hy + 18, 5, C.flour);
  cv.circle(cx, hy + 56, 9, [120, 60, 40, 255]);
  cv.circle(cx, hy + 56, 5, [90, 40, 30, 255]);
  // Whiskers.
  for (const s of [-1, 1]) {
    cv.line(cx + s * 44, hy + 34, cx + s * 104, hy + 22, 3, [255, 250, 240, 220]);
    cv.line(cx + s * 44, hy + 44, cx + s * 106, hy + 44, 3, [255, 250, 240, 220]);
    cv.line(cx + s * 44, hy + 54, cx + s * 104, hy + 66, 3, [255, 250, 240, 220]);
  }
  // Flour smudge on the cheek.
  cv.circle(cx - 78, hy + 40, 9, [255, 252, 244, 200]);
  cv.circle(cx - 68, hy + 50, 6, [255, 252, 244, 200]);

  // ---- Chef hat, slightly tilted, a size too big.
  cv.poly([[cx - 74, 352], [cx + 74, 344], [cx + 78, 306], [cx - 78, 314]], C.white);
  cv.circle(cx - 52, 300, 34, C.white);
  cv.circle(cx, 288, 40, C.white);
  cv.circle(cx + 52, 300, 34, C.white);
  cv.circle(cx - 40, 292, 8, [232, 232, 228, 255]);
  cv.circle(cx + 30, 282, 8, [232, 232, 228, 255]);
  // Flour puff drifting off the hat.
  cv.glow(cx - 96, 286, 26, [255, 255, 255, 140]);
}

// ---------------------------------------------------------------- Sign
function drawSign(cv: Canvas): void {
  // Chalkboard hung on the counter front: the joke in small lettering.
  const sx = 360;
  const sy = 800;
  cv.line(sx + 60, 776, sx + 60, sy, 4, [90, 58, 30, 255]);
  cv.line(sx + 300, 776, sx + 300, sy, 4, [90, 58, 30, 255]);
  cv.roundRect(sx, sy, 360, 128, 10, C.board);
  cv.roundRect(sx + 8, sy + 8, 344, 112, 8, [44, 56, 50, 255]);
  drawTextCentered(cv, "MIAOW'S BAKERY", sx + 180, sy + 22, 3.4, C.chalk);
  drawTextCentered(cv, "OPEN! HUMANS AWAY", sx + 180, sy + 58, 2.6, [232, 178, 60, 255]);
  drawTextCentered(cv, "SHHH... THE CAT IS BAKING", sx + 180, sy + 88, 2.2, C.chalk);
}

// ---------------------------------------------------------------- Mouse
function drawMouse(cv: Canvas): void {
  // A tiny mouse in a little apron, the cat's secret helper, peeking out.
  const mx = 946;
  const my = 950;
  cv.circle(mx - 10, my - 46, 8, [160, 160, 165, 255]);
  cv.circle(mx + 10, my - 46, 8, [160, 160, 165, 255]);
  cv.circle(mx - 10, my - 46, 4, C.pink);
  cv.circle(mx + 10, my - 46, 4, C.pink);
  cv.ellipse(mx, my - 18, 20, 26, [178, 178, 184, 255]);
  cv.ellipse(mx, my - 8, 12, 16, [210, 210, 214, 255]);
  cv.circle(mx - 7, my - 26, 3, [20, 20, 20, 255]);
  cv.circle(mx + 7, my - 26, 3, [20, 20, 20, 255]);
  cv.circle(mx, my - 18, 3, C.pink);
  // Tiny apron.
  cv.poly([[mx - 12, my - 12], [mx + 12, my - 12], [mx + 14, my + 8], [mx - 14, my + 8]], C.cream);
  // Tail curling on the floor.
  cv.path([[mx + 18, my + 6], [mx + 44, my + 12], [mx + 58, my + 2]], 5, C.pink);
}

// ---------------------------------------------------------------- Scene
function drawScene(): Canvas {
  const cv = new Canvas();
  drawRoom(cv);
  drawShelves(cv);
  drawOven(cv);
  drawCounter(cv);
  drawCat(cv);
  drawSign(cv);
  drawMouse(cv);
  // Warm vignette: soft dark corners.
  for (let i = 0; i < 10; i++) {
    const t = i / 10;
    cv.rect(0, 0, W, 26 + t * 10, [60, 30, 10, Math.round(14 * (1 - t))]);
  }
  return cv;
}

function downsample(cv: Canvas): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * CW + x * SS + dx) * 4;
          r += cv.data[i];
          g += cv.data[i + 1];
          b += cv.data[i + 2];
        }
      }
      const o = (y * W + x) * 4;
      const n = SS * SS;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = 255;
    }
  }
  return out;
}

function main(): void {
  const cv = drawScene();
  const img = downsample(cv);
  const png = encodePng(W, H, img);
  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", png);
  console.log(`wrote /output/entry.png (${png.length} bytes, ${W}x${H})`);
}

main();
