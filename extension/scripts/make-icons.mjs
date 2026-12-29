// Draws an original popcorn-bucket icon and writes PNGs (16/32/48/128) with no dependencies.
import { deflateSync } from "node:zlib";
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");
mkdirSync(out, { recursive: true });

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};
const png = (size, rgba) => {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
};

// Scene in a 0..1 unit square. Returns [r,g,b,a] or null.
const PURPLE = [124, 92, 255], RED = [229, 72, 77], WHITE = [250, 248, 255], CORN = [255, 224, 130], CORN2 = [255, 244, 200];
const puffs = [
  [0.30, 0.36, 0.13], [0.50, 0.30, 0.15], [0.70, 0.36, 0.13],
  [0.40, 0.24, 0.11], [0.60, 0.23, 0.11], [0.50, 0.16, 0.09],
];
function sample(x, y) {
  // rounded-square purple background
  const r = 0.2, cx = Math.min(Math.max(x, r), 1 - r), cy = Math.min(Math.max(y, r), 1 - r);
  if ((x - cx) ** 2 + (y - cy) ** 2 > r * r) return null;
  // bucket: trapezoid from y=0.42 to 0.88, top width 0.56, bottom width 0.40
  if (y >= 0.42 && y <= 0.88) {
    const t = (y - 0.42) / 0.46, half = 0.28 - 0.08 * t, left = 0.5 - half;
    if (x >= left && x <= 1 - left) {
      const stripe = Math.floor(((x - left) / (2 * half)) * 5);
      return stripe % 2 === 0 ? RED : WHITE;
    }
  }
  for (let i = puffs.length - 1; i >= 0; i--) {
    const [px, py, pr] = puffs[i];
    const d = Math.hypot(x - px, y - py);
    if (d <= pr) return d < pr * 0.55 && i % 2 ? CORN2 : CORN;
  }
  return PURPLE;
}

for (const size of [16, 32, 48, 128]) {
  const ss = 4, buf = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
      const c = sample((px + (sx + 0.5) / ss) / size, (py + (sy + 0.5) / ss) / size);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const i = (py * size + px) * 4;
    if (a) { buf[i] = r / a; buf[i + 1] = g / a; buf[i + 2] = b / a; buf[i + 3] = (a / (ss * ss)) * 255; }
  }
  writeFileSync(join(out, `icon${size}.png`), png(size, buf));
}
console.log("Icons written to", out);
