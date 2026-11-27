// Dependency-free PWA icon generator: rasterizes the π mark (rounded-rect
// SDFs, 4× supersampled) and writes PNGs with zlib. Run: node scripts/make-icons.mjs
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

const BG = [0x13, 0x11, 0x10]; // #131110
const FG = [0xd4, 0xa2, 0x53]; // #d4a253

// Signed distance to an axis-aligned rounded rectangle [x0,y0]-[x1,y1], corner radius r.
function sdRoundRect(px, py, x0, y0, x1, y1, r) {
  const qx = Math.abs(px - (x0 + x1) / 2) - (x1 - x0) / 2 + r;
  const qy = Math.abs(py - (y0 + y1) / 2) - (y1 - y0) / 2 + r;
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(ax, ay) - r;
}

function render(size) {
  const S = size / 512; // scale from the 512 design grid
  const radius = 108 * S;
  const parts = [
    [96, 120, 416, 172, 26], // top bar
    [128, 152, 180, 400, 26], // left leg
    [332, 152, 384, 400, 26], // right leg
  ].map(([x0, y0, x1, y1, r]) => [x0 * S, y0 * S, x1 * S, y1 * S, r * S]);

  const SS = 4; // supersampling factor
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(stride * size);

  for (let y = 0; y < size; y++) {
    const base = y * stride;
    raw[base] = 0; // PNG filter: none
    for (let x = 0; x < size; x++) {
      let inGlyph = 0;
      let inside = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const px = x + (sx + 0.5) / SS;
          const py = y + (sy + 0.5) / SS;
          if ((px < radius || px > size - radius) && (py < radius || py > size - radius)) {
            const cxr = Math.max(radius, Math.min(px, size - radius));
            const cyr = Math.max(radius, Math.min(py, size - radius));
            if (Math.hypot(px - cxr, py - cyr) <= radius) inside++;
          } else inside++;
          let d = Infinity;
          for (const [x0, y0, x1, y1, r] of parts) d = Math.min(d, sdRoundRect(px, py, x0, y0, x1, y1, r));
          if (d <= 0) inGlyph++;
        }
      }
      const g = inGlyph / (SS * SS);
      const a = inside / (SS * SS);
      const off = base + 1 + x * 4;
      raw[off] = Math.round(BG[0] * (1 - g) + FG[0] * g);
      raw[off + 1] = Math.round(BG[1] * (1 - g) + FG[1] * g);
      raw[off + 2] = Math.round(BG[2] * (1 - g) + FG[2] * g);
      raw[off + 3] = Math.round(255 * a);
    }
  }
  return raw;
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(render(size))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(new URL("../public/icons/", import.meta.url), { recursive: true });
writeFileSync(new URL("../public/icons/icon-192.png", import.meta.url), png(192));
writeFileSync(new URL("../public/icons/icon-512.png", import.meta.url), png(512));
console.log("icons written: public/icons/icon-192.png, icon-512.png");
