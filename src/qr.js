/* QR code of a link, without libraries: bytes, error correction M, versions 1-10 (up to 213 bytes). ISO/IEC 18004. */

// For each version: [codewords of correction per block, blocks of the 1st group, their data, blocks of the 2nd group, their data]
const BLOCKS = [[10, 1, 16], [16, 1, 28], [26, 1, 44], [18, 2, 32], [24, 2, 43], [16, 4, 27], [18, 4, 31], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44]];
const ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 128 ? 0x11d : 0);
}
const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);

/** Correction codewords (Reed-Solomon) of a block. */
function correction(data, n) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((g, k) => {
      next[k] ^= g;
      next[k + 1] ^= mul(g, EXP[i]);
    });
    gen = next;
  }
  const rest = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rest[i];
    if (f) gen.forEach((g, k) => (rest[i + k] ^= mul(g, f)));
  }
  return rest.slice(data.length);
}

const MASKS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** The less regular the drawing, the easier to read. */
function penalty(m) {
  const n = m.length;
  let p = 0;
  let dark = 0;
  for (const get of [(i, k) => m[i][k], (i, k) => m[k][i]]) {
    for (let i = 0; i < n; i++) {
      let line = '';
      for (let k = 0; k < n; k++) line += get(i, k) ? '1' : '0';
      for (const run of line.match(/0{5,}|1{5,}/g) || []) p += run.length - 2;
      for (let k = 0; k + 11 <= n; k++) if (/^(10111010000|00001011101)$/.test(line.slice(k, k + 11))) p += 40;
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      dark += m[r][c] ? 1 : 0;
      if (r && c && !!m[r][c] === !!m[r - 1][c] && !!m[r][c] === !!m[r][c - 1] && !!m[r][c] === !!m[r - 1][c - 1]) p += 3;
    }
  }
  return p + Math.floor(Math.abs((dark * 20) / (n * n) - 10)) * 10;
}

/** Text → rows of booleans (true = dark). */
function qrMatrix(text) {
  const bytes = new TextEncoder().encode(text);
  const room = ([, a, x, b = 0, y = 0]) => a * x + b * y;
  const v = BLOCKS.findIndex((b, i) => bytes.length + (i < 9 ? 2 : 3) <= room(b)) + 1;
  if (!v) throw new Error('QR: text too long');
  const spec = BLOCKS[v - 1];
  const total = room(spec);

  // Data: kind (0100 = bytes), length, text, end, filling
  let bits = '0100' + bytes.length.toString(2).padStart(v < 10 ? 8 : 16, '0');
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  bits += '0'.repeat(Math.min(4, total * 8 - bits.length));
  bits += '0'.repeat((8 - (bits.length % 8)) % 8);
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2));
  for (let i = 0; data.length < total; i++) data.push(i % 2 ? 0x11 : 0xec);
  const [ec, a, x, b = 0, y = 0] = spec;
  const blocks = [];
  for (let i = 0, at = 0; i < a + b; i++) {
    const len = i < a ? x : y;
    blocks.push(data.slice(at, at + len));
    at += len;
  }
  const fix = blocks.map((d) => correction(d, ec));
  const words = [];
  for (let i = 0; i < Math.max(x, y); i++) for (const d of blocks) if (i < d.length) words.push(d[i]);
  for (let i = 0; i < ec; i++) for (const d of fix) words.push(d[i]);
  const stream = words.map((w) => w.toString(2).padStart(8, '0')).join('');

  // Fixed parts: `set` says which squares are taken
  const n = 17 + 4 * v;
  const m = Array.from({ length: n }, () => new Array(n).fill(false));
  const set = Array.from({ length: n }, () => new Array(n).fill(false));
  const put = (r, c, on) => {
    if (r < 0 || c < 0 || r >= n || c >= n) return;
    m[r][c] = on;
    set[r][c] = true;
  };
  for (const [r0, c0] of [[0, 0], [0, n - 7], [n - 7, 0]]) {
    for (let r = -1; r <= 7; r++) for (let c = -1; c <= 7; c++) put(r0 + r, c0 + c, r >= 0 && r <= 6 && c >= 0 && c <= 6 && (r % 6 === 0 || c % 6 === 0 || (r > 1 && r < 5 && c > 1 && c < 5)));
  }
  for (const r0 of ALIGN[v - 1]) {
    for (const c0 of ALIGN[v - 1]) {
      if (set[r0][c0]) continue;
      for (let r = -2; r <= 2; r++) for (let c = -2; c <= 2; c++) put(r0 + r, c0 + c, Math.max(Math.abs(r), Math.abs(c)) !== 1);
    }
  }
  for (let i = 8; i < n - 8; i++) {
    if (!set[6][i]) put(6, i, i % 2 === 0);
    if (!set[i][6]) put(i, 6, i % 2 === 0);
  }
  const format = (mask) => {
    const d = mask; // correction M = 00
    let e = d << 10;
    for (let i = 14; i >= 10; i--) if ((e >> i) & 1) e ^= 0x537 << (i - 10);
    const f = ((d << 10) | e) ^ 0x5412;
    for (let i = 0; i < 15; i++) {
      const on = !!((f >> i) & 1);
      put(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, on);
      put(8, i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, on);
    }
    put(n - 8, 8, true);
  };
  format(0);
  if (v >= 7) {
    let e = v << 12;
    for (let i = 17; i >= 12; i--) if ((e >> i) & 1) e ^= 0x1f25 << (i - 12);
    const f = (v << 12) | e;
    for (let i = 0; i < 18; i++) {
      const on = !!((f >> i) & 1);
      put(Math.floor(i / 3), n - 11 + (i % 3), on);
      put(n - 11 + (i % 3), Math.floor(i / 3), on);
    }
  }

  // The data, in columns of two from the bottom right
  const path = [];
  for (let c = n - 1, up = true; c > 0; c -= 2, up = !up) {
    if (c === 6) c--;
    for (let i = 0; i < n; i++) for (const k of [c, c - 1]) if (!set[up ? n - 1 - i : i][k]) path.push([up ? n - 1 - i : i, k]);
  }
  let best = null;
  MASKS.forEach((mask, k) => {
    path.forEach(([r, c], i) => (m[r][c] = (stream[i] === '1') !== mask(r, c)));
    format(k);
    const p = penalty(m);
    if (!best || p < best.p) best = { p, m: m.map((row) => [...row]) };
  });
  return best.m;
}

/** SVG path of the dark squares, with the white margin of 4 that readers need: { size, d }. */
function qrPath(text) {
  const m = qrMatrix(text);
  let d = '';
  m.forEach((row, r) => row.forEach((on, c) => on && (d += `M${c + 4} ${r + 4}h1v1h-1z`)));
  return { size: m.length + 8, d };
}

export { qrMatrix, qrPath };
