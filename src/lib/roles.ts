/**
 * Color roles from a list of colors. Pure, so the build and the browser share it.
 */
import { contrast, mix, mutedFor, oklch } from './color';

export interface RoleColor {
  hex: string;
  name?: string | null;
  role?: string | null;
}

/**
 * Assign UI roles for the "in use" preview. Uses roles from the source when
 * present, otherwise: lightest = background, darkest = text, most chromatic = accent.
 */
export function assignRoles(colors: RoleColor[]) {
  const hexes = colors.map((c) => c.hex);
  const byRole = (r: string) => colors.find((c) => c.role === r)?.hex;
  const byL = [...hexes].sort((a, b) => oklch(b).l - oklch(a).l);
  const background = byRole('background') ?? byL[0];
  const text =
    byRole('text') ??
    [...hexes].sort((a, b) => contrast(b, background) - contrast(a, background))[0];
  const rest = hexes.filter((h) => h !== background && h !== text);
  const pool = rest.length ? rest : hexes;
  const accent =
    byRole('accent') ?? byRole('primary') ?? [...pool].sort((a, b) => oklch(b).c - oklch(a).c)[0];
  const surface = byRole('surface') ?? pool.find((h) => h !== accent) ?? background;
  return { background, surface, text, accent };
}

/** The brand lab's six roles for a palette. */
export function labColors(colors: RoleColor[]) {
  const { background, surface, text, accent } = assignRoles(colors);
  const taken = [background, surface, text, accent];
  const accent2 =
    [...new Set(colors.map((c) => c.hex))]
      .filter((h) => !taken.includes(h))
      .sort((a, b) => oklch(b).c - oklch(a).c)[0] ?? mix(accent, background, 0.5);
  return { bg: background, surface, text, muted: mutedFor(text, background), accent, accent2 };
}
