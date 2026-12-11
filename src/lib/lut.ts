/**
 * 3D color lookup tables for the LUT effect. Reads .cube and .3dl files, cleans up
 * their file names, and packs any table into one shape the renderer can sample: a
 * LUT_N³ grid laid out as LUT_N slices side by side in an RGBA texture. Also bakes a
 * few looks of our own so the effect works before anything is loaded.
 *
 * Pure functions, no DOM: the page and the build both import it.
 */

/** Every table is resampled to this many steps a side. */
export const LUT_N = 33;

/** A packed table: (n·n) × n RGBA texels, x = r + b·n, y = g. */
export interface PackedLut {
  n: number;
  rgba: Uint8Array;
}

/** Grid values in 0–1, red changing fastest: index = r + g·n + b·n·n. */
interface Grid {
  n: number;
  data: Float32Array;
}

const lines = (text: string) =>
  text
    .split(/\r?\n|\r/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

/** Adobe .cube: optional TITLE and DOMAIN lines, LUT_3D_SIZE, then rows of floats, red fastest. */
export function parseCube(text: string): Grid {
  let n = 0;
  let min = [0, 0, 0];
  let max = [1, 1, 1];
  const vals: number[] = [];
  for (const l of lines(text)) {
    const head = l.split(/\s+/)[0].toUpperCase();
    if (head === 'LUT_3D_SIZE') n = parseInt(l.split(/\s+/)[1], 10);
    else if (head === 'LUT_1D_SIZE') throw new Error('1D LUTs are not supported');
    else if (head === 'DOMAIN_MIN') min = l.split(/\s+/).slice(1, 4).map(Number);
    else if (head === 'DOMAIN_MAX') max = l.split(/\s+/).slice(1, 4).map(Number);
    else if (/^[-+.\d]/.test(l)) {
      const p = l.split(/\s+/).map(Number);
      if (p.length >= 3) vals.push(p[0], p[1], p[2]);
    }
  }
  if (!n || n < 2 || n > 128) throw new Error('No LUT_3D_SIZE');
  if (vals.length !== n * n * n * 3) throw new Error(`Expected ${n ** 3} rows, found ${vals.length / 3}`);
  // Outputs are in the domain's units; bring them to 0–1.
  const data = new Float32Array(vals.length);
  for (let i = 0; i < vals.length; i++) {
    const c = i % 3;
    data[i] = (vals[i] - min[c]) / (max[c] - min[c] || 1);
  }
  return { n, data };
}

/**
 * Autodesk .3dl: an optional first row of input steps (one per grid step), then rows
 * of integers with blue changing fastest. Values are 10, 12 or 16 bit; the depth is
 * the smallest that holds the largest value, never the file's own maximum.
 */
export function parse3dl(text: string): Grid {
  const rows: number[][] = [];
  let steps = 0;
  for (const l of lines(text)) {
    if (!/^\d/.test(l)) continue;
    const p = l.split(/\s+/).map(Number);
    if (p.length > 3 && !rows.length) steps = p.length;
    else if (p.length === 3) rows.push(p);
  }
  const n = steps || Math.round(Math.cbrt(rows.length));
  if (n < 2 || rows.length !== n * n * n) throw new Error(`Expected ${n ** 3} rows, found ${rows.length}`);
  let top = 0;
  for (const r of rows) top = Math.max(top, r[0], r[1], r[2]);
  const depth = [1023, 4095, 16383, 65535].find((d) => top <= d) ?? top;
  const data = new Float32Array(n * n * n * 3);
  rows.forEach((row, k) => {
    const r = Math.floor(k / (n * n));
    const g = Math.floor(k / n) % n;
    const b = k % n;
    const o = (r + g * n + b * n * n) * 3;
    data[o] = row[0] / depth;
    data[o + 1] = row[1] / depth;
    data[o + 2] = row[2] / depth;
  });
  return { n, data };
}

/** Parses by extension. Throws with a short reason on anything it can't read. */
export function parseLut(fileName: string, text: string): Grid {
  if (/\.cube$/i.test(fileName)) return parseCube(text);
  if (/\.3dl$/i.test(fileName)) return parse3dl(text);
  throw new Error('Not a .cube or .3dl file');
}

/** Trilinear sample of a grid at r, g, b in 0–1. */
function sample(g: Grid, r: number, gr: number, b: number, out: number[]) {
  const n = g.n;
  const x = r * (n - 1);
  const y = gr * (n - 1);
  const z = b * (n - 1);
  const x0 = Math.min(n - 2, Math.floor(x));
  const y0 = Math.min(n - 2, Math.floor(y));
  const z0 = Math.min(n - 2, Math.floor(z));
  const fx = x - x0;
  const fy = y - y0;
  const fz = z - z0;
  for (let c = 0; c < 3; c++) {
    const at = (i: number, j: number, k: number) => g.data[(x0 + i + (y0 + j) * n + (z0 + k) * n * n) * 3 + c];
    const c00 = at(0, 0, 0) * (1 - fx) + at(1, 0, 0) * fx;
    const c10 = at(0, 1, 0) * (1 - fx) + at(1, 1, 0) * fx;
    const c01 = at(0, 0, 1) * (1 - fx) + at(1, 0, 1) * fx;
    const c11 = at(0, 1, 1) * (1 - fx) + at(1, 1, 1) * fx;
    out[c] = (c00 * (1 - fy) + c10 * fy) * (1 - fz) + (c01 * (1 - fy) + c11 * fy) * fz;
  }
}

const byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));

/** Packs a grid (resampled to LUT_N when it isn't already) into the texture layout. */
export function pack(g: Grid): PackedLut {
  const n = LUT_N;
  const rgba = new Uint8Array(n * n * n * 4);
  const c = [0, 0, 0];
  for (let b = 0; b < n; b++)
    for (let gr = 0; gr < n; gr++)
      for (let r = 0; r < n; r++) {
        if (g.n === n) {
          const o = (r + gr * n + b * n * n) * 3;
          c[0] = g.data[o];
          c[1] = g.data[o + 1];
          c[2] = g.data[o + 2];
        } else sample(g, r / (n - 1), gr / (n - 1), b / (n - 1), c);
        const t = (r + b * n + gr * n * n) * 4;
        rgba[t] = byte(c[0]);
        rgba[t + 1] = byte(c[1]);
        rgba[t + 2] = byte(c[2]);
        rgba[t + 3] = 255;
      }
  return { n, rgba };
}

/** Bakes a color function into a packed table. */
function bake(f: (c: number[]) => number[]): PackedLut {
  const n = LUT_N;
  const data = new Float32Array(n * n * n * 3);
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        const out = f([r / (n - 1), g / (n - 1), b / (n - 1)]);
        data.set(out.map((v) => Math.max(0, Math.min(1, v))), (r + g * n + b * n * n) * 3);
      }
  return pack({ n, data });
}

/* ------------------------------------------------------------------ names */

const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
// A few spellings that turn up in LUT packs, fixed once the name is split into words.
const SPELLING: Record<string, string> = {
  Ageof: 'Age of',
  Apocolypse: 'Apocalypse',
  Coolas: 'Cool as',
  Contrasy: 'Contrasty',
  Mily: 'Milky',
  Warml: 'Warm',
  Bw: 'B&W',
  BW: 'B&W',
  Cc: 'CC',
  Ill: 'I’ll',
};

const words = (s: string) =>
  s
    .replace(/[_]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

const titled = (ws: string[]) =>
  ws
    .map((w, i) => {
      const fixed = SPELLING[w] ?? w;
      if (fixed !== w) return fixed;
      if (i > 0 && SMALL.has(w.toLowerCase())) return w.toLowerCase();
      return /^[a-z]/.test(w) ? w[0].toUpperCase() + w.slice(1) : w;
    })
    .join(' ')
    .replace(/\bSci Fi\b/g, 'Sci-Fi');

/** A group name from a folder: "Vendor - Finishing LUTS" reads as "Finishing LUTs". */
const folderGroup = (folder: string) => {
  const last = folder.split(' - ').pop()!.trim();
  return titled(words(last)).replace(/\bLUTS\b/g, 'LUTs');
};

/**
 * A readable name and group from a LUT file's path: drops the extension and a vendor
 * prefix ("XYZ - ", "XYZ_LUT_"), splits underscores and CamelCase, and takes a
 * category right after the prefix (Cinematic, BW…) as the group, else the folder.
 */
export function cleanName(path: string): { name: string; group: string } {
  const parts = path.split(/[\\/]/);
  let base = parts.pop()!.replace(/\.(cube|3dl)$/i, '').trim();
  let group = '';
  const cat = base.match(/^[A-Z]{2,5}_LUTS?_(Basic|BW|Cinematic|Everyday|Specialty|Film|Creative|Portrait|Travel)_(.+)$/i);
  if (cat) {
    group = titled(words(cat[1]));
    base = cat[2];
  } else {
    base = base.replace(/^[A-Z]{2,5}(\s*-\s*|_LUTS?_|_)/, '');
  }
  const name = titled(words(base)) || 'Untitled';
  const folder = parts.pop();
  return { name, group: group || (folder ? folderGroup(folder) : '') || 'Loaded' };
}

/* ---------------------------------------------------------------- built-ins */

const L = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const sat = (c: number[], s: number) => {
  const l = L(c);
  return c.map((v) => l + (v - l) * s);
};
/** Contrast around mid grey along a smoothstep, k = 0 (none) to 1 (full S). */
const curve = (v: number, k: number) => {
  const x = Math.max(0, Math.min(1, v));
  return x + (x * x * (3 - 2 * x) - x) * k;
};
const S = (c: number[], k: number) => c.map((v) => curve(v, k));

export interface Look {
  id: string;
  name: string;
  group: string;
}

/** Looks of our own, as color functions on 0–1 sRGB. */
const BUILT_IN: (Look & { f: (c: number[]) => number[] })[] = [
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    group: 'Cores',
    f: (c) => {
      const l = L(c);
      const w = [c[0] * 1.05 + 0.02 * (1 - l) ** 3, c[1] * 1.0 + 0.012 * (1 - l) ** 3, c[2] * 0.86];
      return S(sat(w, 1.12), 0.3);
    },
  },
  {
    id: 'teal-amber',
    name: 'Teal & Amber',
    group: 'Cores',
    f: (c) => {
      const l = L(c);
      const lo = (1 - l) ** 2;
      const hi = l * l;
      return S(sat([c[0] - 0.05 * lo + 0.07 * hi, c[1] + 0.03 * lo + 0.025 * hi, c[2] + 0.07 * lo - 0.07 * hi], 1.05), 0.4);
    },
  },
  {
    id: 'faded-film',
    name: 'Faded Film',
    group: 'Cores',
    f: (c) => {
      const l = L(c);
      const s = sat(S(c, 0.15), 0.85);
      return [0.07 + s[0] * 0.87, 0.075 + s[1] * 0.86 + 0.012 * (1 - l), 0.08 + s[2] * 0.83];
    },
  },
  {
    id: 'bleach',
    name: 'Bleach Bypass',
    group: 'Cores',
    f: (c) => {
      const l = L(c);
      const ov = c.map((v) => (l < 0.5 ? 2 * v * l : 1 - 2 * (1 - v) * (1 - l)));
      return S(sat(c.map((v, i) => v + (ov[i] - v) * 0.6), 0.55), 0.35);
    },
  },
  {
    id: 'cross-process',
    name: 'Cross Process',
    group: 'Cores',
    f: (c) => sat([curve(c[0], 0.65), curve(c[1], 0.3) * 1.02, 0.12 + c[2] * 0.72], 1.15),
  },
  {
    id: 'blue-hour',
    name: 'Blue Hour',
    group: 'Cores',
    f: (c) => {
      const d = c.map((v) => Math.max(0, v - 0.03) / 0.97);
      return S(sat([d[0] * 0.88, d[1] * 0.97, d[2] * 1.1 + 0.02], 0.8), 0.25);
    },
  },
  {
    id: 'silver',
    name: 'Silver',
    group: 'Cores',
    f: (c) => {
      const l = curve(0.36 * c[0] + 0.5 * c[1] + 0.14 * c[2], 0.5);
      return [l * 0.98, l * 0.99, Math.min(1, l * 1.02 + 0.005)];
    },
  },
  {
    id: 'sepia',
    name: 'Sepia Print',
    group: 'Cores',
    f: (c) => {
      const l = 0.04 + curve(L(c), 0.2) * 0.92;
      return [l * 1.07, l * 0.98, l * 0.8];
    },
  },
];

export const LOOKS: Look[] = BUILT_IN.map(({ id, name, group }) => ({ id, name, group }));
export const DEFAULT_LOOK = BUILT_IN[0].id;

const baked = new Map<string, PackedLut>();
/** A built-in look's table, baked on first use. */
export function builtInLut(id: string): PackedLut | null {
  const hit = baked.get(id);
  if (hit) return hit;
  const look = BUILT_IN.find((l) => l.id === id);
  if (!look) return null;
  const lut = bake(look.f);
  baked.set(id, lut);
  return lut;
}

/** The table that changes nothing, for a layer whose LUT isn't in this browser. */
export function identityLut(): PackedLut {
  let lut = baked.get('');
  if (!lut) baked.set('', (lut = bake((c) => c)));
  return lut;
}
