import { brandRoles } from './brand';
import { contrast, mix, oklch, oklchToHex } from './color';

/**
 * The five interface tokens dressed in a palette, for the design system page's
 * playground. Free of astro:content so it runs in the browser. Every theme keeps
 * ink at 7:1 or better on the ground and muted at 4.5:1 or better on both ground
 * and raised, deriving values where the palette has none that work.
 */

export const TOKEN_NAMES = ['ground', 'raised', 'ink', 'muted', 'rule'] as const;
export type TokenName = (typeof TOKEN_NAMES)[number];
export type Tokens = Record<TokenName, string>;
export type Mode = 'light' | 'dark';

export interface Theme {
  light: Tokens;
  dark: Tokens;
  /** The palette's lead color, for the few places the page shows one. */
  accent: string;
}

const MUTED_MIN = 4.6;

/** Push `ink` away from `ground` until it reaches 7:1. */
function strong(ink: string, ground: string): string {
  const end = oklch(ground).l > 0.5 ? '#000000' : '#FFFFFF';
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = mix(ink, end, t);
    if (contrast(c, ground) >= 7) return c;
  }
  return end;
}

/** `ink` eased toward `ground` as far as it can go while reading on ground and raised. */
export function mutedOn(ink: string, ground: string, raised: string): string {
  for (let t = 0.7; t > 0; t -= 0.02) {
    const m = mix(ink, ground, t);
    if (contrast(m, ground) >= MUTED_MIN && contrast(m, raised) >= MUTED_MIN) return m;
  }
  return ink;
}

/** Raised, muted and rule for a ground and ink, the way the default tokens relate. */
export function derive(ground: string, ink: string, mode: Mode): Tokens {
  const raised =
    mode === 'light'
      ? oklch(ground).l > 0.985
        ? mix(ground, ink, 0.035)
        : mix(ground, '#FFFFFF', 0.6)
      : mix(ground, ink, 0.05);
  return {
    ground,
    raised,
    ink,
    muted: mutedOn(ink, ground, raised),
    rule: mix(ground, ink, mode === 'light' ? 0.12 : 0.14),
  };
}

export function themeFrom(hexes: string[]): Theme {
  const list = [...new Set(hexes)];
  const byL = [...list].sort((a, b) => oklch(b).l - oklch(a).l);
  const top = oklch(byL[0]);
  const bottom = oklch(byL[byL.length - 1]);

  // A palette's own paper and night when it has them, otherwise tints of its extremes.
  const lightGround = top.l >= 0.9 ? byL[0] : oklchToHex(0.96, Math.min(top.c, 0.025), top.h);
  const darkGround = bottom.l <= 0.27 ? byL[byL.length - 1] : oklchToHex(0.2, Math.min(bottom.c, 0.03), bottom.h);
  const best = (ground: string) => [...list].sort((a, b) => contrast(b, ground) - contrast(a, ground))[0];

  return {
    light: derive(lightGround, strong(best(lightGround), lightGround), 'light'),
    dark: derive(darkGround, strong(best(darkGround), darkGround), 'dark'),
    accent: brandRoles(list.map((hex) => ({ hex }))).primary,
  };
}

const decl = (t: Tokens) =>
  `${TOKEN_NAMES.map((n) => `--${n}:${t[n]};`).join('')}--focus:${t.ink};`;

/** :root overrides for the tokens. `mode` null follows the system setting. */
export function tokensCss(light: Tokens, dark: Tokens, mode: Mode | null): string {
  if (mode) return `:root:root{${decl(mode === 'light' ? light : dark)}color-scheme:${mode}}`;
  return (
    `:root:root{${decl(light)}color-scheme:light}` +
    `@media (prefers-color-scheme:dark){:root:root{${decl(dark)}color-scheme:dark}}`
  );
}

/** The same overrides, readable, for the Tokens section and the copy button. */
export function tokensBlock(light: Tokens, dark: Tokens, extra: string[] = []): string {
  const lines = (t: Tokens) => TOKEN_NAMES.map((n) => `  --${n}: ${t[n].toLowerCase()};`).concat(`  --focus: ${t.ink.toLowerCase()};`);
  return [
    ':root {',
    ...lines(light),
    ...extra.map((l) => `  ${l}`),
    '',
    '  color-scheme: light;',
    '}',
    '',
    '@media (prefers-color-scheme: dark) {',
    '  :root {',
    ...lines(dark).map((l) => `  ${l}`),
    '    color-scheme: dark;',
    '  }',
    '}',
  ].join('\n');
}
