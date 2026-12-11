import { BLENDS, EFFECTS, effectById } from './effects';
import { DEFAULT_LOOK } from './lut';

/**
 * Effect layers for the effects page. A stack runs top to bottom: the first layer
 * reads the source, every later one reads the result so far, and each is blended
 * over what it was given at its own mix. Styles are named stacks.
 *
 * Pure data and functions, shared by the page and the build. Anything read from a
 * URL or storage goes through `sanitizeStack`, which drops unknown effects and clamps
 * every number, so a hand-edited link can't push a shader out of range.
 */

export const MAX_LAYERS = 6;

export interface Layer {
  fx: string;
  /** Hidden layers stay in the stack but don't render. */
  on: boolean;
  /** 0–1: how much of the layer shows over what it was given. */
  mix: number;
  /** Index into BLENDS. */
  blend: number;
  /** One per param of the effect, in order. */
  values: number[];
  /** The LUT effect's table: a built-in look's id or a loaded one's. */
  lut?: string;
}

export interface Style {
  id: string;
  name: string;
  blurb: string;
  layers: Layer[];
}

const BLEND = Object.fromEntries(BLENDS.map((b, i) => [b.toLowerCase(), i]));

/** A layer of `fx` at its defaults, with `set` overriding params by key. */
export function layer(fx: string, set: Record<string, number> = {}, mix = 1, blend = 'normal'): Layer {
  const e = effectById(fx);
  if (!e) throw new Error(`Unknown effect ${fx}`);
  const l: Layer = { fx, on: true, mix, blend: BLEND[blend] ?? 0, values: e.params.map((p) => set[p.key] ?? p.value) };
  if (fx === 'lut') l.lut = DEFAULT_LOOK;
  return l;
}

export const STYLES: Style[] = [
  {
    id: 'newsprint',
    name: 'Newsprint',
    blurb: 'Contrast pushed, then a coarse dot screen on paper, with a little grain on top.',
    layers: [layer('adjust', { contrast: 1.35 }), layer('halftone', { cell: 7, angle: 30 }), layer('film-grain', { grain: 0.45, grade: 0, vignette: 0.25 }, 0.7)],
  },
  {
    id: 'riso-zine',
    name: 'Riso zine',
    blurb: 'Flattened into a few bands first, so the two inks print in clean shapes, off register.',
    layers: [layer('posterize', { bands: 4, edges: 0.35 }), layer('riso', { register: 4, grain: 0.7 })],
  },
  {
    id: 'terminal',
    name: 'Terminal',
    blurb: 'Glyphs on a curved tube: ASCII over high contrast, seen through scanlines.',
    layers: [layer('adjust', { contrast: 1.45 }), layer('ascii', { cell: 10 }), layer('scanlines', { line: 3, curve: 0.3, tint: 0.35 })],
  },
  {
    id: 'banknote',
    name: 'Banknote',
    blurb: 'The palette mapped onto the tones, engraved in lines, then aged.',
    layers: [layer('gradient-map', { contrast: 1.2 }), layer('line-screen', { spacing: 6, angle: 18, wave: 0.55 }), layer('film-grain', { grain: 0.3, grade: 0.3, vignette: 0.6 }, 0.6, 'multiply')],
  },
  {
    id: 'dream-glass',
    name: 'Dream glass',
    blurb: 'Softened, seen through fluted glass, with the palette laid in over it in soft light.',
    layers: [layer('blur', { radius: 6 }), layer('glass', { ribs: 12, refraction: 0.7, frost: 0.35 }), layer('gradient-map', {}, 0.65, 'soft light')],
  },
  {
    id: 'arcade',
    name: 'Arcade',
    blurb: 'Big ordered-dither pixels in four steps of the palette on a glowing tube.',
    layers: [layer('dither', { pixel: 5, levels: 4, contrast: 1.3 }), layer('scanlines', { line: 5, curve: 0.45, tint: 0.2 })],
  },
  {
    id: 'melt',
    name: 'Melt',
    blurb: 'Bright runs sorted into streaks, flattened into palette bands and grained.',
    layers: [layer('pixel-sort', { threshold: 0.4, length: 260 }), layer('posterize', { bands: 6, edges: 0.2 }, 0.75), layer('film-grain', { grain: 0.4, grade: 0.4 })],
  },
  {
    id: 'bloom',
    name: 'Bloom',
    blurb: 'A wide blur screened back over the image so highlights glow, graded into the palette.',
    layers: [layer('blur', { radius: 22 }, 0.7, 'screen'), layer('gradient-map', { contrast: 1 }, 0.45, 'soft light'), layer('film-grain', { grain: 0.35, grade: 0.2, vignette: 0.55 })],
  },
];

export const styleById = (id: string | null) => STYLES.find((s) => s.id === id) ?? null;

const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;

/** A clean layer from anything, or null when it names no known effect. */
export function sanitizeLayer(raw: unknown): Layer | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Partial<Layer>;
  const e = typeof o.fx === 'string' ? effectById(o.fx) : null;
  if (!e) return null;
  const vals = Array.isArray(o.values) ? o.values : [];
  return {
    fx: e.id,
    on: o.on !== false,
    mix: num(o.mix, 0, 1, 1),
    blend: Math.round(num(o.blend, 0, BLENDS.length - 1, 0)),
    values: e.params.map((p, i) => {
      const v = num(vals[i], p.min, p.max, p.value);
      return p.options || p.step >= 1 ? Math.round(v) : v;
    }),
    ...(e.id === 'lut' ? { lut: lutId(o.lut) } : {}),
  };
}

/** A LUT id as stored: short and plain, or the default look. */
const lutId = (v: unknown) => (typeof v === 'string' && /^[\w-]{1,40}$/.test(v) ? v : DEFAULT_LOOK);

export function sanitizeStack(raw: unknown): Layer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(sanitizeLayer)
    .filter((l): l is Layer => !!l)
    .slice(0, MAX_LAYERS);
}

const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

/** Whether two stacks render the same (hidden layers and all). */
export function sameStack(a: Layer[], b: Layer[]) {
  return (
    a.length === b.length &&
    a.every(
      (l, i) =>
        l.fx === b[i].fx &&
        l.on === b[i].on &&
        l.blend === b[i].blend &&
        l.lut === b[i].lut &&
        close(l.mix, b[i].mix) &&
        l.values.every((v, k) => close(v, b[i].values[k])),
    )
  );
}

/** The style a stack is, untouched, if any. */
export const styleOf = (stack: Layer[]) => STYLES.find((s) => sameStack(s.layers, stack)) ?? null;

export const cloneStack = (stack: Layer[]): Layer[] => stack.map((l) => ({ ...l, values: [...l.values] }));

/* ------------------------------------------------------------------ URL token */

// Compact JSON, one array per layer: [fx, values, mix, blend, on?, lut?], then base64url.
// `on` is written whenever a LUT follows it, so the positions stay unambiguous.
const b64 = (s: string) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
const round = (n: number) => Math.round(n * 1000) / 1000;

export function encodeStack(stack: Layer[]): string {
  return b64(
    JSON.stringify(
      stack.map((l) => [l.fx, l.values.map(round), round(l.mix), l.blend, ...(l.lut ? [l.on ? 1 : 0, l.lut] : l.on ? [] : [0])]),
    ),
  );
}

/** The inverse of encodeStack, or null when the token isn't one. Never throws. */
export function decodeStack(token: string): Layer[] | null {
  try {
    const arr = JSON.parse(unb64(token));
    if (!Array.isArray(arr)) return null;
    const stack = sanitizeStack(
      arr.map((x) => (Array.isArray(x) ? { fx: x[0], values: x[1], mix: x[2], blend: x[3], on: x[4] !== 0, lut: x[5] } : null)),
    );
    return stack.length || !arr.length ? stack : null;
  } catch {
    return null;
  }
}

/** Every effect is reachable as a one-layer stack, which is what `?fx=<id>` opens. */
export const single = (fx: string) => (effectById(fx) ? [layer(fx)] : [layer(EFFECTS[0].id)]);
