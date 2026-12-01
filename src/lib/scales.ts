import { contrast, hueFamily, inkOn, mutedFor, oklch, tonalScale, wcagLevel, type ScaleStep } from './color';

type Color = { hex: string; name: string | null; role: string | null };
type Level = 'AAA' | 'AA' | 'AA18' | 'Low';

export interface Check {
  bg: string;
  fg: string;
  ratio: number;
  level: Level;
}

export interface CardStep extends ScaleStep {
  /** Compact OKLCH, e.g. oklch(0.63 0.152 24). */
  oklch: string;
  /** Text color that reads on this step at 4.5:1 or better. */
  ink: string;
}

export interface ScaleCard {
  hex: string;
  label: string;
  token: string;
  /** "h 24" or "neutral". */
  hueText: string;
  family: string;
  tag: string;
  /** One line on what the color is for. */
  use: string;
  index: string;
  total: string;
  steps: CardStep[];
  base: CardStep;
  /** Ink and label color for a card filled with the source color. */
  ink: string;
  muted: string;
  /** Gradient card: three key steps and three contrast chips. */
  rows: CardStep[];
  chips: Check[];
  /** Spec sheet badges by step: the source, the step used as ink, the quieter text step. */
  marks: Record<number, string>;
  /** Length of the longest word in the name, to size it so no word breaks. */
  longestWord: number;
  /** Spec sheet: the main ink and a quieter step on the source color. */
  textChecks: (Check & { name: string })[];
  /** The palette color that contrasts most with this one. */
  pair: { label: string; hex: string; ratio: number } | null;
  /** Type specimen: a regular and a bold sample, and the size ramp. */
  weights: (Check & { weight: number; name: string })[];
  sizes: number[];
  /** Soft card: filled with step 100, five steps below with what they are for. */
  soft: { bg: string; ink: string; muted: string; rows: (CardStep & { use: string })[] };
}

const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48];

const USE: Record<string, string> = {
  background: 'The page everything sits on.',
  surface: 'Cards, panels and sheets.',
  text: 'Words, icons and rules.',
  accent: 'The one thing to press.',
  primary: 'The brand, out front.',
};

const SOFT_ROWS: [number, string][] = [
  [200, 'hover fill'],
  [400, 'border'],
  [600, 'icon'],
  [800, 'pressed'],
  [950, 'text'],
];

const short = (l: ReturnType<typeof wcagLevel>): Level => (l === 'AA large' ? 'AA18' : (l ?? 'Low'));

const check = (bg: string, fg: string): Check => {
  const ratio = contrast(fg, bg);
  return { bg, fg, ratio, level: short(wcagLevel(ratio)) };
};

/** The better of two inks on `bg`, or plain black or white when neither reaches 4.5:1. */
const readable = (bg: string, a: string, b: string) => {
  const best = contrast(a, bg) >= contrast(b, bg) ? a : b;
  return contrast(best, bg) >= 4.5 ? best : inkOn(bg);
};

/**
 * Data for the Scales view: one card per distinct color, in four styles that
 * share the same numbers. Colors are deduplicated by hex, keeping the first
 * name. `names` are the palette's CSS variable names, so tokens match the
 * CSS export.
 */
export function scaleCards(
  colors: Color[],
  names: string[],
  prefix: string,
  roles: { background: string; surface: string; text: string; accent: string },
): ScaleCard[] {
  const roleOf = new Map([
    [roles.text, 'text'],
    [roles.surface, 'surface'],
    [roles.accent, 'accent'],
    [roles.background, 'background'],
  ]);
  const distinct = colors
    .map((c, i) => ({ c, i }))
    .filter(({ c }, k, all) => all.findIndex((x) => x.c.hex === c.hex) === k);
  const pad = (n: number) => String(n).padStart(2, '0');

  return distinct.map(({ c, i }, k) => {
    const scale = tonalScale(c.hex);
    // Steps keep the scale's hue even where chroma is too low to show one.
    const fmt = (hex: string) => {
      const { l, c: ch } = oklch(hex);
      return `oklch(${l.toFixed(2)} ${ch.toFixed(3)} ${scale.hue ?? 0})`;
    };
    const first = scale.steps[0].hex;
    const last = scale.steps[scale.steps.length - 1].hex;
    const steps: CardStep[] = scale.steps.map((s) => ({ ...s, oklch: fmt(s.hex), ink: readable(s.hex, first, last) }));
    const at = (n: number) => steps.find((s) => s.step === n)!;
    const base = steps.find((s) => s.base)!;
    const family = hueFamily(c.hex);
    const tag = c.role ?? roleOf.get(c.hex) ?? family;

    const rowSteps = [...new Set([100, base.step, 900])];
    if (rowSteps.length < 3) rowSteps.push(500);
    rowSteps.sort((a, b) => a - b);

    const ink = readable(c.hex, first, last);
    // Quieter text: the step nearest the source, on the ink's side, that still passes AA.
    const inkIsLighter = oklch(ink).l > oklch(c.hex).l;
    const towardInk = inkIsLighter ? [...steps].reverse() : steps;
    const from = towardInk.findIndex((s) => s.base);
    const quiet =
      towardInk.slice(from + 1).find((s) => s.hex !== ink && contrast(s.hex, c.hex) >= 4.5) ??
      towardInk[towardInk.length - 2];

    const others = distinct.filter((o) => o.c.hex !== c.hex);
    const partner = others.sort((a, b) => contrast(b.c.hex, c.hex) - contrast(a.c.hex, c.hex))[0]?.c;

    const softBg = at(100).hex;
    const softInk = readable(softBg, first, last);

    return {
      hex: c.hex,
      label: c.name ?? c.hex,
      token: `--${prefix}-${names[i]}`,
      hueText: scale.hue === null ? 'neutral' : `h ${scale.hue}`,
      family,
      tag,
      use: USE[tag] ?? `A ${family} for supporting detail.`,
      index: pad(k + 1),
      total: pad(distinct.length),
      steps,
      base,
      ink,
      muted: mutedFor(ink, c.hex),
      rows: rowSteps.map(at),
      chips: [
        check(at(100).hex, at(900).hex),
        check(c.hex, readable(c.hex, at(50).hex, at(950).hex)),
        check(at(800).hex, at(50).hex),
      ],
      marks: Object.fromEntries(
        [
          [base.step, 'Source'],
          ...steps.filter((x) => x.hex === ink && !x.base).map((x) => [x.step, 'Ink'] as const),
          ...(quiet.hex !== ink && !quiet.base ? [[quiet.step, 'Quiet'] as const] : []),
        ],
      ),
      longestWord: Math.max(...(c.name ?? c.hex).split(/\s+/).map((w) => w.length)),
      textChecks: [
        { ...check(c.hex, ink), name: ink === first ? '50' : ink === last ? '950' : ink === '#000000' ? 'black' : 'white' },
        { ...check(c.hex, quiet.hex), name: String(quiet.step) },
      ],
      pair: partner ? { label: partner.name ?? partner.hex, hex: partner.hex, ratio: contrast(partner.hex, c.hex) } : null,
      weights: [
        { ...check(at(50).hex, at(950).hex), weight: 400, name: 'Regular' },
        { ...check(at(950).hex, at(50).hex), weight: 700, name: 'Bold' },
      ],
      sizes: SIZES,
      soft: {
        bg: softBg,
        ink: softInk,
        muted: mutedFor(softInk, softBg),
        rows: SOFT_ROWS.map(([n, use]) => ({ ...at(n), use })),
      },
    };
  });
}
