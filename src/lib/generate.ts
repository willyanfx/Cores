/**
 * Palette generators for the /create page. Pure and free of astro:content, so the
 * page script and the build share them. Four methods, each a plain params object
 * in and a list of hexes out:
 *
 * - Harmony: hue rules on a base color, worked in OKLCH so lightness stays even.
 * - Scale: a ramp from one color whose hue and chroma drift toward each end.
 * - Path: anchors joined by curves, with each axis (L, C, h) on its own easing.
 * - Cosine: a + b·cos(2π(c·t + d)) per RGB channel, sampled along t.
 *
 * Everything decoded from a URL or storage goes through `sanitize`, since a NaN
 * reaching `oklchToHex` would never finish lowering its chroma.
 */
import { maxChroma, oklch, oklchToHex } from './color';

export const METHODS = ['harmony', 'scale', 'path', 'cosine'] as const;
export type Method = (typeof METHODS)[number];

export const RULES = ['mono', 'analogous', 'complementary', 'split', 'triad', 'square', 'compound'] as const;
export type Rule = (typeof RULES)[number];

export const EASES = ['linear', 'sine', 'quad', 'cubic', 'out', 'expo'] as const;
export type Ease = (typeof EASES)[number];

export interface HarmonyParams {
  base: string;
  rule: Rule;
  count: number;
  /** Degrees between neighbours for analogous, split and compound. */
  spread: number;
  /** How far extra colors step lighter and darker, in OKLCH lightness. */
  range: number;
  /** Target chroma for every color but the base. */
  chroma: number;
  /** Cap chroma at what every hue in the set can hold, so no color shouts louder. */
  even: boolean;
}

export interface ScaleParams {
  base: string;
  lighter: number;
  darker: number;
  /** Lightness at the light and dark ends. */
  lightL: number;
  darkL: number;
  /** Hue drift in degrees at each end. */
  lightHue: number;
  darkHue: number;
  /** Chroma at each end, as a share of the base's. */
  lightChroma: number;
  darkChroma: number;
}

export interface PathParams {
  anchors: string[];
  /** Colors per segment, counting its start. */
  steps: number;
  easeL: Ease;
  easeC: Ease;
  easeH: Ease;
  /** Bulge lightness up (or down) mid-segment. */
  lift: number;
  /** Extra chroma mid-segment. */
  boost: number;
  /** Run the long way round the hue wheel. */
  long: boolean;
  closed: boolean;
  /** Turn every hue by this much. */
  shift: number;
}

export type Vec3 = [number, number, number];

export interface CosineParams {
  a: Vec3;
  b: Vec3;
  c: Vec3;
  d: Vec3;
  count: number;
}

export interface Params {
  harmony: HarmonyParams;
  scale: ScaleParams;
  path: PathParams;
  cosine: CosineParams;
}

export const DEFAULTS: Params = {
  harmony: { base: '#E4572E', rule: 'split', count: 5, spread: 30, range: 0.18, chroma: 0.16, even: true },
  scale: {
    base: '#3B6FE0',
    lighter: 5,
    darker: 5,
    lightL: 0.97,
    darkL: 0.2,
    lightHue: 20,
    darkHue: -15,
    lightChroma: 0.35,
    darkChroma: 0.7,
  },
  path: {
    anchors: ['#F2C14E', '#E4572E', '#2E2A6B'],
    steps: 4,
    easeL: 'sine',
    easeC: 'out',
    easeH: 'linear',
    lift: 0,
    boost: 0.03,
    long: false,
    closed: false,
    shift: 0,
  },
  cosine: { a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0.33, 0.67], count: 6 },
};

/** Cosine starters, from the classic set of procedural cosine palettes. */
export const COSINE_PRESETS: { name: string; a: Vec3; b: Vec3; c: Vec3; d: Vec3 }[] = [
  { name: 'Spectrum', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0.33, 0.67] },
  { name: 'Ember', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0, 0.1, 0.2] },
  { name: 'Lagoon', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 1], d: [0.3, 0.2, 0.2] },
  { name: 'Citrus', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 1, 0.5], d: [0.8, 0.9, 0.3] },
  { name: 'Dusk', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [1, 0.7, 0.4], d: [0, 0.15, 0.2] },
  { name: 'Candy', a: [0.5, 0.5, 0.5], b: [0.5, 0.5, 0.5], c: [2, 1, 0], d: [0.5, 0.2, 0.25] },
  { name: 'Clay', a: [0.8, 0.5, 0.4], b: [0.2, 0.4, 0.2], c: [2, 1, 1], d: [0, 0.25, 0.25] },
];

// ---- Helpers ---------------------------------------------------------------

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const wrap = (h: number) => ((h % 360) + 360) % 360;
const HEX = /^#[0-9a-f]{6}$/i;

/** A color from OKLCH parts that are always finite and in range. */
function color(l: number, c: number, h: number): string {
  return oklchToHex(clamp(Number.isFinite(l) ? l : 0.5, 0, 1), clamp(Number.isFinite(c) ? c : 0, 0, 0.4), wrap(Number.isFinite(h) ? h : 0));
}

export function ease(name: Ease, t: number): number {
  switch (name) {
    case 'sine':
      return 0.5 - 0.5 * Math.cos(Math.PI * t);
    case 'quad':
      return t * t;
    case 'cubic':
      return t * t * t;
    case 'out':
      return 1 - (1 - t) * (1 - t);
    case 'expo':
      return t === 0 ? 0 : 2 ** (10 * t - 10);
    default:
      return t;
  }
}

/** Small seeded generator, so a reroll can be shared as a link. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Harmony ---------------------------------------------------------------

/** Hue offsets for each rule. Spread sets the gap where a rule has one. */
export function ruleOffsets(rule: Rule, spread: number): number[] {
  switch (rule) {
    case 'mono':
      return [0];
    case 'analogous':
      return [0, -spread, spread, -2 * spread, 2 * spread];
    case 'complementary':
      return [0, 180];
    case 'split':
      return [0, 180 - spread, 180 + spread];
    case 'triad':
      return [0, 120, 240];
    case 'square':
      return [0, 90, 180, 270];
    case 'compound':
      return [0, spread, 180, 180 + spread];
  }
}

// Lightness steps for each pass through the rule's hues: the first pass sits at
// the base's lightness, later passes step lighter, then darker, then further out.
const LEVELS = [0, 1, -1, 0.5, -0.5, 1.5, -1.5, 2];

/**
 * Colors on a hue rule around the base. The base itself is kept as given, first.
 * A gray base (chroma under 0.02) still has a faint hue, and the rule turns from
 * that; Chroma decides how colorful the rest come out.
 */
export function harmony(p: HarmonyParams): string[] {
  const slots = harmonySlots(p);
  const target = harmonyChroma(p, slots);
  return slots.map((s) => (s.base ? p.base.toUpperCase() : color(s.l, target * taper(s.l), s.h)));
}

/** Lightness and hue for each harmony color, before chroma. */
function harmonySlots(p: HarmonyParams): { l: number; h: number; base: boolean }[] {
  const b = oklch(p.base);
  const offsets = ruleOffsets(p.rule, p.spread);
  const k = p.rule === 'analogous' ? Math.min(offsets.length, Math.max(3, Math.ceil(p.count / 2))) : offsets.length;
  const slots = Array.from({ length: p.count }, (_, i) => {
    const level = LEVELS[Math.floor(i / k) % LEVELS.length];
    // Mono has one hue, so every color is a lightness step: alternate lighter and darker in even
    // steps out to ±range, each one distinct however many colors there are.
    const side = Math.ceil(i / 2) / Math.max(1, Math.ceil((p.count - 1) / 2));
    const l = p.rule === 'mono' ? b.l + p.range * side * (i % 2 ? 1 : -1) : b.l + p.range * level;
    return { l: clamp(l, 0.14, 0.97), h: wrap(b.h + offsets[i % k]), base: i === 0 };
  });
  // Mono is one hue in steps, so read it light to dark.
  if (p.rule === 'mono') slots.sort((x, y) => y.l - x.l);
  return slots;
}

// Ease chroma off near white and black, where sRGB has little room.
const taper = (l: number) => clamp(Math.min((1 - l) / 0.18, l / 0.3), 0.25, 1);

/**
 * The chroma harmony actually uses: the Chroma setting, or with Even on, the most
 * that every non-base color's hue can hold, whichever is lower.
 */
export function harmonyChroma(p: HarmonyParams, slots = harmonySlots(p)): number {
  const rest = slots.filter((s) => !s.base);
  if (!p.even || !rest.length) return p.chroma;
  return Math.min(p.chroma, ...rest.map((s) => maxChroma(s.l, s.h) / taper(s.l)));
}

// ---- Scale -----------------------------------------------------------------

/** Lightest to darkest, with the base in place. */
export function scale(p: ScaleParams): string[] {
  const b = oklch(p.base);
  const side = (n: number, endL: number, hue: number, chroma: number) =>
    Array.from({ length: n }, (_, i) => {
      const t = (i + 1) / n;
      return color(lerp(b.l, endL, t), b.c * lerp(1, chroma, t), b.h + hue * t);
    });
  // A base already past an end still gets distinct steps: they reach a little beyond it.
  const light = side(p.lighter, Math.max(p.lightL, Math.min(0.99, b.l + 0.08)), p.lightHue, p.lightChroma).reverse();
  const dark = side(p.darker, Math.min(p.darkL, Math.max(0.03, b.l - 0.08)), p.darkHue, p.darkChroma);
  return [...light, p.base.toUpperCase(), ...dark];
}

/** 50–950 names when a scale has eleven steps, otherwise 1 to n. */
export function scaleNames(n: number): string[] {
  const named = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
  return n === 11 ? named : Array.from({ length: n }, (_, i) => String(i + 1));
}

// ---- Path ------------------------------------------------------------------

/** Colors along curves joining the anchors. */
export function path(p: PathParams): string[] {
  const pts = p.anchors.map((hex) => oklch(hex));
  const out: string[] = [];
  const segs = p.closed ? pts.length : pts.length - 1;
  for (let s = 0; s < segs; s++) {
    const a = pts[s];
    const z = pts[(s + 1) % pts.length];
    // A gray end has no real hue; borrow the other end's so the path doesn't swing.
    const ha = a.c < 0.02 ? z.h : a.h;
    const hz = z.c < 0.02 ? a.h : z.h;
    let dh = wrap(hz - ha);
    if (dh > 180) dh -= 360;
    if (p.long && dh !== 0) dh = dh > 0 ? dh - 360 : dh + 360;
    const last = !p.closed && s === segs - 1;
    const n = last ? p.steps + 1 : p.steps;
    for (let i = 0; i < n; i++) {
      const t = i / p.steps;
      const bump = Math.sin(Math.PI * t);
      out.push(
        color(
          lerp(a.l, z.l, ease(p.easeL, t)) + p.lift * bump,
          lerp(a.c, z.c, ease(p.easeC, t)) + p.boost * bump,
          ha + dh * ease(p.easeH, t) + p.shift,
        ),
      );
    }
  }
  return out;
}

// ---- Cosine ----------------------------------------------------------------

const toHex = (rgb: number[]) =>
  '#' +
  rgb
    .map((v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();

/** One cosine palette color at t in 0–1. */
export function cosineAt(p: Pick<CosineParams, 'a' | 'b' | 'c' | 'd'>, t: number): string {
  return toHex([0, 1, 2].map((i) => p.a[i] + p.b[i] * Math.cos(2 * Math.PI * (p.c[i] * t + p.d[i]))));
}

/** `count` colors, each from the middle of its slice of the curve, so a full-period curve doesn't repeat its ends. */
export function cosine(p: CosineParams): string[] {
  return Array.from({ length: p.count }, (_, i) => cosineAt(p, (i + 0.5) / p.count));
}

/** The whole curve as a CSS gradient, sampled finely enough to look continuous. */
export function cosineGradient(p: CosineParams, stops = 24): string {
  return `linear-gradient(90deg, ${Array.from({ length: stops }, (_, i) => cosineAt(p, i / (stops - 1))).join(', ')})`;
}

// ---- Run -------------------------------------------------------------------

export function run(method: Method, params: Params): string[] {
  switch (method) {
    case 'harmony':
      return harmony(params.harmony);
    case 'scale':
      return scale(params.scale);
    case 'path':
      return path(params.path);
    case 'cosine':
      return cosine(params.cosine);
  }
}

// ---- Random ----------------------------------------------------------------

/** Fresh params for a method, keeping its shape (count, steps) where that helps. */
export function randomize(method: Method, prev: Params, seed: number): Params {
  const r = rng(seed);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const hue = () => r() * 360;
  const vivid = (l: number, h: number) => color(l, maxChroma(l, h) * lerp(0.55, 0.95, r()), h);
  const next: Params = structuredClone(prev);
  switch (method) {
    case 'harmony': {
      const rule = pick(RULES);
      next.harmony = {
        ...prev.harmony,
        base: vivid(lerp(0.5, 0.75, r()), hue()),
        rule,
        spread: Math.round(lerp(20, 45, r())),
        chroma: +lerp(0.08, 0.2, r()).toFixed(3),
      };
      break;
    }
    case 'scale':
      next.scale = {
        ...prev.scale,
        base: vivid(lerp(0.45, 0.65, r()), hue()),
        lightHue: Math.round(lerp(-30, 30, r())),
        darkHue: Math.round(lerp(-30, 30, r())),
        lightChroma: +lerp(0.2, 0.8, r()).toFixed(2),
        darkChroma: +lerp(0.4, 1, r()).toFixed(2),
      };
      break;
    case 'path': {
      const n = prev.path.anchors.length;
      const start = hue();
      const turn = lerp(60, 200, r()) * (r() < 0.5 ? -1 : 1);
      next.path = {
        ...prev.path,
        anchors: Array.from({ length: n }, (_, i) => {
          const t = n === 1 ? 0 : i / (n - 1);
          const l = lerp(lerp(0.85, 0.95, r()), lerp(0.22, 0.35, r()), r() < 0.25 ? 1 - t : t);
          return vivid(l, start + turn * t);
        }),
        easeL: pick(EASES),
        easeC: pick(EASES),
        easeH: pick(EASES),
        boost: +lerp(0, 0.08, r()).toFixed(3),
      };
      break;
    }
    case 'cosine': {
      const v = (lo: number, hi: number): Vec3 => [0, 1, 2].map(() => +lerp(lo, hi, r()).toFixed(2)) as Vec3;
      next.cosine = { ...prev.cosine, a: v(0.3, 0.7), b: v(0.2, 0.5), c: v(0.3, 1.5), d: v(0, 1) };
      break;
    }
  }
  return next;
}

// ---- Sanitize --------------------------------------------------------------

const num = (v: unknown, lo: number, hi: number, fallback: number, int = false) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
  return int ? Math.round(n) : n;
};
const hex = (v: unknown, fallback: string) => (typeof v === 'string' && HEX.test(v) ? v.toUpperCase() : fallback);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T =>
  list.includes(v as T) ? (v as T) : fallback;
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const vec = (v: unknown, lo: number, hi: number, fallback: Vec3): Vec3 =>
  Array.isArray(v) && v.length === 3 ? (v.map((x, i) => num(x, lo, hi, fallback[i])) as Vec3) : fallback;

export const LIMITS = {
  count: [2, 10],
  scaleSide: [0, 10],
  anchors: [2, 5],
  steps: [2, 6],
  cosineCount: [2, 12],
} as const;

/** Params for one method from untrusted input, with every field checked and clamped. */
export function sanitize<M extends Method>(method: M, raw: unknown): Params[M] {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULTS;
  switch (method) {
    case 'harmony':
      return {
        base: hex(o.base, d.harmony.base),
        rule: oneOf(o.rule, RULES, d.harmony.rule),
        count: num(o.count, ...LIMITS.count, d.harmony.count, true),
        spread: num(o.spread, 10, 60, d.harmony.spread, true),
        range: num(o.range, 0, 0.35, d.harmony.range),
        chroma: num(o.chroma, 0, 0.32, d.harmony.chroma),
        even: bool(o.even, d.harmony.even),
      } as Params[M];
    case 'scale':
      return {
        base: hex(o.base, d.scale.base),
        lighter: num(o.lighter, ...LIMITS.scaleSide, d.scale.lighter, true),
        darker: num(o.darker, ...LIMITS.scaleSide, d.scale.darker, true),
        lightL: num(o.lightL, 0.5, 0.99, d.scale.lightL),
        darkL: num(o.darkL, 0.05, 0.5, d.scale.darkL),
        lightHue: num(o.lightHue, -90, 90, d.scale.lightHue),
        darkHue: num(o.darkHue, -90, 90, d.scale.darkHue),
        lightChroma: num(o.lightChroma, 0, 2, d.scale.lightChroma),
        darkChroma: num(o.darkChroma, 0, 2, d.scale.darkChroma),
      } as Params[M];
    case 'path': {
      const anchors = Array.isArray(o.anchors) ? o.anchors.filter((h) => typeof h === 'string' && HEX.test(h)) : [];
      return {
        anchors:
          anchors.length >= LIMITS.anchors[0]
            ? anchors.slice(0, LIMITS.anchors[1]).map((h) => (h as string).toUpperCase())
            : d.path.anchors,
        steps: num(o.steps, ...LIMITS.steps, d.path.steps, true),
        easeL: oneOf(o.easeL, EASES, d.path.easeL),
        easeC: oneOf(o.easeC, EASES, d.path.easeC),
        easeH: oneOf(o.easeH, EASES, d.path.easeH),
        lift: num(o.lift, -0.3, 0.3, d.path.lift),
        boost: num(o.boost, 0, 0.15, d.path.boost),
        long: bool(o.long, d.path.long),
        closed: bool(o.closed, d.path.closed),
        shift: num(o.shift, 0, 360, d.path.shift),
      } as Params[M];
    }
    case 'cosine':
      return {
        a: vec(o.a, 0, 1, d.cosine.a),
        b: vec(o.b, 0, 1, d.cosine.b),
        c: vec(o.c, 0, 2, d.cosine.c),
        d: vec(o.d, 0, 1, d.cosine.d),
        count: num(o.count, ...LIMITS.cosineCount, d.cosine.count, true),
      } as Params[M];
  }
  return structuredClone(d[method]);
}

// ---- Share -----------------------------------------------------------------

export interface Shared {
  method: Method;
  params: Params[Method];
  /** Locked colors by position. */
  locks: Record<number, string>;
}

const b64 = (s: string) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s: string) => decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));

/** A short token for ?g=, holding one method's params and its locks. */
export function encode(s: Shared): string {
  return b64(JSON.stringify({ m: s.method, p: s.params, l: s.locks }));
}

/** The inverse of encode, or null when the token isn't one. Never throws. */
export function decode(token: string): Shared | null {
  try {
    const o = JSON.parse(unb64(token));
    if (!o || typeof o !== 'object' || !METHODS.includes(o.m)) return null;
    const locks: Record<number, string> = {};
    if (o.l && typeof o.l === 'object')
      for (const [k, v] of Object.entries(o.l)) {
        const i = Number(k);
        if (Number.isInteger(i) && i >= 0 && i < 32 && typeof v === 'string' && HEX.test(v)) locks[i] = v.toUpperCase();
      }
    return { method: o.m, params: sanitize(o.m as Method, o.p), locks };
  } catch {
    return null;
  }
}
