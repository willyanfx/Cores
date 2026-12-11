/**
 * Interface colors for the UI test bench: a palette dressed as buttons, fields,
 * badges, an alert and a chart, in light and dark. Grounds and inks come from
 * `themeFrom`, the lead color from `brandRoles`. Nothing is nudged to pass: the
 * checks report what the palette actually gives.
 */
import { brandRoles, inkFor } from './brand';
import { contrast, mix } from './color';
import { themeFrom, type Mode } from './theme';

export interface Check {
  label: string;
  ratio: number;
  /** 4.5 for text, 3 for large text and UI parts. */
  need: number;
}

export interface Bench {
  vars: Record<string, string>;
  checks: Check[];
  /** Palette colors that stand off the ground enough to read as chart series. */
  series: string[];
}

export function bench(hexes: string[], mode: Mode): Bench {
  const list = [...new Set(hexes.map((h) => h.toUpperCase()))];
  const t = themeFrom(list)[mode];
  const { primary, accent } = brandRoles(list.map((hex) => ({ hex })));
  const onPrimary = inkFor(primary, list);
  const onAccent = inkFor(accent, list);
  const soft = mix(t.ground, primary, mode === 'light' ? 0.14 : 0.22);
  // Text on the tinted alert: the primary pulled toward the ink until it reads.
  let softInk = t.ink;
  for (let k = 0; k <= 1; k += 0.1) {
    const c = mix(primary, t.ink, k);
    if (contrast(c, soft) >= 4.5) {
      softInk = c;
      break;
    }
  }
  const series = list.filter((h) => contrast(h, t.ground) >= 1.35);

  return {
    vars: {
      '--b-ground': t.ground,
      '--b-raised': t.raised,
      '--b-ink': t.ink,
      '--b-muted': t.muted,
      '--b-rule': t.rule,
      '--b-primary': primary,
      '--b-on-primary': onPrimary,
      '--b-primary-hover': mix(primary, mode === 'light' ? '#000000' : '#FFFFFF', 0.12),
      '--b-primary-press': mix(primary, mode === 'light' ? '#000000' : '#FFFFFF', 0.24),
      '--b-accent': accent,
      '--b-on-accent': onAccent,
      '--b-soft': soft,
      '--b-soft-ink': softInk,
    },
    checks: [
      { label: 'Text on ground', ratio: contrast(t.ink, t.ground), need: 4.5 },
      { label: 'Muted on ground', ratio: contrast(t.muted, t.ground), need: 4.5 },
      { label: 'Label on primary', ratio: contrast(onPrimary, primary), need: 4.5 },
      { label: 'Primary on ground', ratio: contrast(primary, t.ground), need: 3 },
      { label: 'Label on accent', ratio: contrast(onAccent, accent), need: 4.5 },
      { label: 'Alert text', ratio: contrast(softInk, soft), need: 4.5 },
    ],
    series: series.length ? series : list,
  };
}
