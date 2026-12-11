import { hexToRgb, mix, oklch } from './color';

/**
 * Image effects, each a WebGL fragment shader that reads a source texture and prints
 * it in the working palette's inks. The registry is plain data so the page can build
 * its controls from it; the shaders share one prelude (uniforms and helpers). On the
 * page they stack as layers (`src/lib/stack.ts`), each one reading the layer above.
 *
 * Sizes are in reference pixels: 1 means 1px on a 900px-tall frame, so a thumbnail
 * and the full stage show the same pattern at different scales.
 */

export interface Param {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  /** Named choices instead of a slider; value is the index. */
  options?: string[];
  /** What the lowest value reads as, when it means "off" rather than a number. */
  zero?: string;
}

export interface Effect {
  id: string;
  name: string;
  /** One line under the name, in the cards' small mono type. */
  tag: string;
  blurb: string;
  /** Which inks it prints with, for the panel. */
  inks: 'ramp' | 'duo' | 'riso' | 'source';
  params: Param[];
  /** Fragment shader body: helpers plus `void main()`. */
  body: string;
}

export const PRELUDE = /* glsl */ `precision highp float;
uniform sampler2D uTex;
uniform sampler2D uGlyphs;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uInk[8];
uniform float uN;
uniform vec3 uPaper;
uniform vec3 uInkA;
uniform vec3 uInkB;
uniform vec4 uP;
#define S (uRes.y / 900.0)
#define TAU 6.2831853

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 src(vec2 uv) { return texture2D(uTex, clamp(uv, 0.0, 1.0)).rgb; }
// Palette inks run dark to light; uN of them are set, the rest repeat the lightest.
vec3 inkAt(float i) {
  vec3 c = uInk[0];
  for (int k = 1; k < 8; k++) { if (float(k) <= i + 0.5) c = uInk[k]; }
  return c;
}
vec3 ramp(float t) {
  float x = clamp(t, 0.0, 1.0) * (uN - 1.0);
  float i = floor(x);
  return mix(inkAt(i), inkAt(min(i + 1.0, uN - 1.0)), x - i);
}
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
`;

export const VERTEX = /* glsl */ `attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

/** Glyphs for the ASCII effect, light to dense. */
export const GLYPHS = ' .:-=+*#%@';

const p = (key: string, label: string, min: number, max: number, step: number, value: number, options?: string[]): Param => ({
  key,
  label,
  min,
  max,
  step,
  value,
  options,
});

/**
 * The layer blend: draws one effect's output (uTop) over what it was given (uBase)
 * in one of BLENDS, then mixes the result back over the base by uMix.
 */
export const BLENDS = ['Normal', 'Multiply', 'Screen', 'Overlay', 'Soft light', 'Difference', 'Lighten', 'Darken'];

export const BLEND_FRAGMENT = /* glsl */ `precision highp float;
uniform sampler2D uBase;
uniform sampler2D uTop;
uniform vec2 uRes;
uniform float uMix;
uniform float uMode;
vec3 blend(vec3 b, vec3 t) {
  if (uMode < 0.5) return t;
  if (uMode < 1.5) return b * t;
  if (uMode < 2.5) return 1.0 - (1.0 - b) * (1.0 - t);
  if (uMode < 3.5) return mix(2.0 * b * t, 1.0 - 2.0 * (1.0 - b) * (1.0 - t), step(0.5, b));
  if (uMode < 4.5) return (1.0 - 2.0 * t) * b * b + 2.0 * t * b;
  if (uMode < 5.5) return abs(b - t);
  if (uMode < 6.5) return max(b, t);
  return min(b, t);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 b = texture2D(uBase, uv).rgb;
  vec3 t = texture2D(uTop, uv).rgb;
  gl_FragColor = vec4(mix(b, clamp(blend(b, t), 0.0, 1.0), uMix), 1.0);
}`;

export const EFFECTS: Effect[] = [
  {
    id: 'dither',
    name: 'Dither',
    tag: 'bayer 8×8 ordered',
    blurb: 'Light steps through the palette, dark to light, with an 8×8 Bayer matrix deciding each pixel.',
    inks: 'ramp',
    params: [p('pixel', 'Pixel', 1, 10, 1, 3), p('levels', 'Levels', 2, 8, 1, 6), p('contrast', 'Contrast', 0.5, 2, 0.05, 1.15)],
    body: /* glsl */ `
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }
void main() {
  float px = max(1.0, floor(uP.x * S + 0.5));
  vec2 cell = floor(gl_FragCoord.xy / px);
  vec2 uv = (cell + 0.5) * px / uRes;
  float l = clamp((luma(src(uv)) - 0.5) * uP.z + 0.5, 0.0, 1.0);
  float L = max(2.0, min(uP.y, uN));
  float idx = clamp(floor(l * (L - 1.0) + bayer8(cell)), 0.0, L - 1.0);
  gl_FragColor = vec4(inkAt(floor(idx / (L - 1.0) * (uN - 1.0) + 0.5)), 1.0);
}`,
  },
  {
    id: 'ascii',
    name: 'ASCII',
    tag: 'tone-mapped glyph grid',
    blurb: 'Each cell becomes one of ten glyphs by brightness, lit in the palette over its darkest ink.',
    inks: 'ramp',
    params: [p('cell', 'Cell', 6, 28, 1, 12), p('contrast', 'Contrast', 0.5, 2, 0.05, 1.25), p('color', 'Color', 0, 1, 0.01, 1)],
    body: /* glsl */ `
void main() {
  float cs = max(4.0, uP.x * S);
  vec2 cell = floor(gl_FragCoord.xy / cs);
  vec2 uv = (cell + 0.5) * cs / uRes;
  float l = clamp((luma(src(uv)) - 0.5) * uP.y + 0.5, 0.0, 1.0);
  float g = min(floor(l * ${GLYPHS.length}.0), ${GLYPHS.length - 1}.0);
  vec2 local = fract(gl_FragCoord.xy / cs);
  float m = texture2D(uGlyphs, vec2((g + local.x) / ${GLYPHS.length}.0, local.y)).r;
  vec3 fg = mix(inkAt(uN - 1.0), ramp(0.35 + 0.65 * l), uP.z);
  vec3 bg = mix(uInk[0], ramp(l), 0.12);
  gl_FragColor = vec4(mix(bg, fg, clamp(m * 1.3, 0.0, 1.0)), 1.0);
}`,
  },
  {
    id: 'halftone',
    name: 'Halftone',
    tag: 'rotated dot screen',
    blurb: 'A rotated grid of dots in the darkest ink, each sized by how dark the image is under it.',
    inks: 'duo',
    params: [p('cell', 'Cell', 4, 32, 0.5, 10), p('angle', 'Angle', 0, 90, 1, 45), p('gain', 'Gain', 0.5, 1.5, 0.01, 1)],
    body: /* glsl */ `
void main() {
  float cs = max(3.0, uP.x * S);
  float a = radians(uP.y);
  vec2 q = rot(a) * gl_FragCoord.xy;
  vec2 cc = (floor(q / cs) + 0.5) * cs;
  float l = luma(src((rot(-a) * cc) / uRes));
  float r = sqrt(clamp(1.0 - l, 0.0, 1.0)) * uP.z * cs * 0.72;
  float m = 1.0 - smoothstep(r - 0.75, r + 0.75, length(q - cc));
  gl_FragColor = vec4(mix(uPaper, uInk[0], m), 1.0);
}`,
  },
  {
    id: 'line-screen',
    name: 'Line screen',
    tag: 'engraving line screen',
    blurb: 'Parallel lines that swell in the shadows and bend with the tones, like an engraved banknote.',
    inks: 'duo',
    params: [p('spacing', 'Spacing', 3, 24, 0.5, 8), p('angle', 'Angle', 0, 180, 1, 25), p('wave', 'Wave', 0, 1, 0.01, 0.4)],
    body: /* glsl */ `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float sp = max(2.0, uP.x * S);
  vec2 q = rot(radians(uP.y)) * gl_FragCoord.xy;
  float l = luma(src(uv));
  float y = q.y / sp + uP.z * 0.6 * sin(q.x / sp * 0.35 + l * 5.0);
  float f = abs(fract(y) - 0.5) * 2.0;
  float w = clamp(1.0 - l, 0.0, 1.0) * 1.05;
  float aa = 1.2 / sp;
  float m = 1.0 - smoothstep(w - aa, w + aa, f);
  gl_FragColor = vec4(mix(uPaper, uInk[0], m), 1.0);
}`,
  },
  {
    id: 'riso',
    name: 'Riso',
    tag: 'two-ink print, off register',
    blurb: 'Two inks from the palette printed one over the other on paper, grainy and slightly off register.',
    inks: 'riso',
    params: [p('register', 'Register', 0, 10, 0.1, 3), p('grain', 'Grain', 0, 1, 0.01, 0.6), p('density', 'Density', 0.5, 1.6, 0.01, 1.05)],
    body: /* glsl */ `
// Splits a color into the two inks: in optical density (-log) the inks add, so solve
// a·DA + b·DB ≈ D(color) by least squares. Falls back to darkness when the inks are alike.
vec2 separate(vec3 c) {
  vec3 dA = -log(max(uInkA, 0.03));
  vec3 dB = -log(max(uInkB, 0.03));
  vec3 d = max(-log(max(c, 0.03) / max(uPaper, 0.03)), 0.0);
  float aa = dot(dA, dA), ab = dot(dA, dB), bb = dot(dB, dB);
  float det = aa * bb - ab * ab;
  if (det < 1e-3 * aa * bb) { float k = 1.0 - luma(c); return vec2(k, k * 0.5); }
  float xa = dot(dA, d), xb = dot(dB, d);
  return vec2(bb * xa - ab * xb, aa * xb - ab * xa) / det;
}
float layer(float d, vec2 g, float seed) {
  d = clamp(d * uP.z, 0.0, 1.0);
  float n = hash(g + seed);
  return mix(d, smoothstep(n - 0.12, n + 0.12, d), uP.y);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 off = vec2(uP.x, -uP.x * 0.6) * S / uRes;
  vec2 g = floor(gl_FragCoord.xy / max(1.0, 1.5 * S));
  float a = layer(separate(src(uv + off)).x, g, 0.0);
  float b = layer(separate(src(uv - off)).y, g, 17.31);
  vec3 c = uPaper * mix(vec3(1.0), uInkA, a) * mix(vec3(1.0), uInkB, b);
  c *= 0.965 + 0.035 * hash(gl_FragCoord.xy * 0.37);
  gl_FragColor = vec4(c, 1.0);
}`,
  },
  {
    id: 'scanlines',
    name: 'Scanlines',
    tag: 'crt, rolling bar',
    blurb: 'A curved tube with scanlines, a phosphor mask and a rolling bar, its tones pulled into the palette.',
    inks: 'ramp',
    params: [p('line', 'Line', 2, 12, 0.5, 4), p('curve', 'Curve', 0, 1, 0.01, 0.35), p('tint', 'Tint', 0, 1, 0.01, 0.75)],
    body: /* glsl */ `
void main() {
  vec2 cc = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  cc *= 1.0 + uP.y * 0.16 * dot(cc, cc);
  if (abs(cc.x) > 1.0 || abs(cc.y) > 1.0) { gl_FragColor = vec4(uInk[0] * 0.5, 1.0); return; }
  vec2 uv = cc * 0.5 + 0.5;
  float ca = 1.6 * S / uRes.x;
  vec3 c = vec3(src(uv + vec2(ca, 0.0)).r, src(uv).g, src(uv - vec2(ca, 0.0)).b);
  c = mix(c, ramp(luma(c)), uP.z);
  float lh = max(2.0, uP.x * S);
  c *= 0.6 + 0.4 * (0.5 + 0.5 * cos(TAU * gl_FragCoord.y / lh));
  float m = mod(floor(gl_FragCoord.x / max(1.0, S)), 3.0);
  c *= m < 1.0 ? vec3(1.0, 0.86, 0.86) : (m < 2.0 ? vec3(0.86, 1.0, 0.86) : vec3(0.86, 0.86, 1.0));
  c += 0.07 * (1.0 - smoothstep(0.0, 0.07, abs(fract(uv.y + uTime / 4.0) - 0.5)));
  c *= 1.0 - 0.45 * pow(length(cc) * 0.72, 2.6);
  gl_FragColor = vec4(c * 1.18, 1.0);
}`,
  },
  {
    id: 'glass',
    name: 'Glass',
    tag: 'fluted glass panel',
    blurb: 'Seen through ribbed glass: each flute flips and squeezes the image, with a frosted edge and a highlight.',
    inks: 'source',
    params: [p('ribs', 'Ribs', 4, 48, 1, 16), p('refraction', 'Refraction', 0, 1, 0.01, 0.55), p('frost', 'Frost', 0, 1, 0.01, 0.2)],
    body: /* glsl */ `
vec3 look(vec2 uv, float f, float k) {
  float x = (floor(uv.x * uP.x) + 0.5 + (f - 0.5) * (1.0 - 2.2 * k)) / uP.x;
  vec2 base = vec2(x, uv.y + sin(f * 3.14159) * 0.012 * k);
  vec3 acc = vec3(0.0);
  float rad = uP.z * 7.0 * S;
  float spin = hash(gl_FragCoord.xy) * TAU;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.39996 + spin;
    float r = sqrt((float(i) + 0.5) / 8.0) * rad;
    acc += src(base + vec2(cos(a), sin(a)) * r / uRes);
  }
  return acc / 8.0;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float f = fract(uv.x * uP.x);
  float k = uP.y;
  vec3 c = vec3(look(uv, f, k * 1.04).r, look(uv, f, k).g, look(uv, f, k * 0.96).b);
  c *= 0.84 + 0.16 * sin(f * 3.14159);
  float spec = smoothstep(0.75, 1.0, sin((f - 0.12) * 3.14159));
  c = mix(c, inkAt(uN - 1.0), spec * 0.3 * k);
  gl_FragColor = vec4(c, 1.0);
}`,
  },
  {
    id: 'materials',
    name: 'Materials',
    tag: 'glass & metal panes',
    blurb:
      'A pane laid over the image in one of ten CSS materials, from clear glass to brushed aluminium: backdrop blur, tint, border and inset light. Recipes after @volkanakielle.',
    inks: 'source',
    params: [
      p('material', 'Material', 0, 9, 1, 1, ['Clear', 'Frosted', 'Liquid', 'Satin', 'Smoked', 'Amber', 'Pearl', 'Obsidian', 'Chrome', 'Aluminium']),
      p('size', 'Size', 0.3, 0.9, 0.01, 0.56),
      p('radius', 'Radius', 0, 160, 1, 56),
      p('ink', 'Ink', 0, 1, 0.01, 0),
    ],
    // Each material is its CSS recipe: backdrop blur and saturate, a background (flat or a
    // gradient, kept premultiplied like CSS), inset box-shadows, then a 1px border. Lengths are
    // reference pixels, so a 24px blur is 24px on a 900px-tall frame.
    body: /* glsl */ `
vec4 mSt[5];
float mPos[5];
float mBlur, mSat, mAng, mBorder, mHiA, mHiY, mHiB, mLoA, mLoY, mLoB, mGlowA, mGlowB, mOpaque, mBrushed;

vec4 hx(float r, float g, float b, float a) { return vec4(vec3(r, g, b) * (a / 255.0) / 255.0, a / 255.0); }
void solid(vec4 c) { for (int k = 0; k < 5; k++) { mSt[k] = c; mPos[k] = float(k) / 4.0; } }
void three(vec4 a, vec4 b, float pb, vec4 c) {
  mSt[0] = a; mPos[0] = 0.0; mSt[1] = b; mPos[1] = pb;
  mSt[2] = c; mPos[2] = 1.0; mSt[3] = c; mPos[3] = 1.0; mSt[4] = c; mPos[4] = 1.0;
}

void setMaterial(float m) {
  mBlur = 0.0; mSat = 1.0; mAng = 180.0; mBorder = 0.0;
  mHiA = 0.0; mHiY = 0.0; mHiB = 0.0; mLoA = 0.0; mLoY = 0.0; mLoB = 0.0;
  mGlowA = 0.0; mGlowB = 0.0; mOpaque = 0.0; mBrushed = 0.0;
  if (m < 0.5) {        // Clear
    solid(hx(255.0, 255.0, 255.0, 10.0)); mBlur = 2.0; mBorder = 179.0 / 255.0; mHiA = 1.0; mHiY = 1.0;
  } else if (m < 1.5) { // Frosted
    solid(hx(255.0, 255.0, 255.0, 89.0)); mBlur = 24.0; mSat = 1.4; mBorder = 140.0 / 255.0;
  } else if (m < 2.5) { // Liquid
    solid(hx(255.0, 255.0, 255.0, 15.0)); mBlur = 4.0; mSat = 1.8;
    mHiA = 230.0 / 255.0; mHiY = 2.0; mHiB = 1.0;
    mLoA = 89.0 / 255.0; mLoY = -2.0; mLoB = 1.0;
    mGlowA = 89.0 / 255.0; mGlowB = 28.0;
  } else if (m < 3.5) { // Satin
    solid(hx(250.0, 249.0, 246.0, 140.0)); mBlur = 48.0; mBorder = 102.0 / 255.0;
  } else if (m < 4.5) { // Smoked
    solid(hx(20.0, 20.0, 19.0, 115.0)); mBlur = 16.0; mSat = 1.2; mBorder = 36.0 / 255.0;
  } else if (m < 5.5) { // Amber
    solid(hx(229.0, 82.0, 40.0, 56.0)); mBlur = 18.0; mSat = 1.6; mBorder = 89.0 / 255.0;
  } else if (m < 6.5) { // Pearl
    three(hx(255.0, 255.0, 255.0, 166.0), hx(236.0, 232.0, 244.0, 89.0), 0.45, hx(232.0, 242.0, 238.0, 115.0));
    mAng = 140.0; mBlur = 28.0;
  } else if (m < 7.5) { // Obsidian
    three(hx(255.0, 255.0, 255.0, 41.0), hx(10.0, 10.0, 10.0, 184.0), 0.4, hx(10.0, 10.0, 10.0, 184.0));
    mAng = 165.0; mBlur = 10.0; mHiA = 89.0 / 255.0; mHiY = 1.0;
  } else if (m < 8.5) { // Chrome
    mSt[0] = hx(247.0, 247.0, 245.0, 255.0); mPos[0] = 0.0;
    mSt[1] = hx(156.0, 152.0, 151.0, 255.0); mPos[1] = 0.36;
    mSt[2] = hx(237.0, 237.0, 234.0, 255.0); mPos[2] = 0.5;
    mSt[3] = hx(85.0, 84.0, 79.0, 255.0); mPos[3] = 0.64;
    mSt[4] = hx(212.0, 211.0, 207.0, 255.0); mPos[4] = 1.0;
    mOpaque = 1.0; mHiA = 1.0; mHiY = 1.0;
  } else {              // Aluminium
    three(hx(217.0, 217.0, 214.0, 255.0), hx(183.0, 182.0, 178.0, 255.0), 0.55, hx(207.0, 206.0, 202.0, 255.0));
    mOpaque = 1.0; mBrushed = 1.0;
  }
}

vec4 grad(float t) {
  vec4 c = mSt[0];
  for (int k = 1; k < 5; k++) {
    if (t > mPos[k - 1]) c = mix(mSt[k - 1], mSt[k], clamp((t - mPos[k - 1]) / max(mPos[k] - mPos[k - 1], 1e-4), 0.0, 1.0));
  }
  return c;
}

float box(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// A gaussian backdrop blur (CSS blur(n) is a deviation of n), sampled on a golden-angle disc.
vec3 backdrop(vec2 uv, float sig) {
  if (sig < 0.5) return src(uv);
  vec3 acc = vec3(0.0);
  float wsum = 0.0;
  float spin = hash(gl_FragCoord.xy) * TAU;
  for (int i = 0; i < 64; i++) {
    float fi = float(i);
    float r = sqrt((fi + 0.5) / 64.0) * 2.5 * sig;
    float a = fi * 2.39996 + spin;
    float w = exp(-0.5 * r * r / (sig * sig));
    acc += src(uv + vec2(cos(a), sin(a)) * r / uRes) * w;
    wsum += w;
  }
  return acc / wsum;
}

// Ink pulls a tint toward the palette's lead ink at the same lightness.
vec4 inked(vec4 c) {
  if (c.a < 0.001 || uP.w < 0.001) return c;
  vec3 u = c.rgb / c.a;
  vec3 t = clamp(uInkA * luma(u) / max(luma(uInkA), 0.05), 0.0, 1.0);
  return vec4(mix(u, t, uP.w) * c.a, c.a);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  setMaterial(floor(uP.x + 0.5));
  float hp = max(1.0, S);
  vec2 hs = vec2(uP.y * uRes.x * 0.5, 0.0);
  hs.y = min(hs.x * 1.3, uRes.y * 0.46);
  float r = min(uP.z * S, min(hs.x, hs.y));
  vec2 p = gl_FragCoord.xy - uRes * 0.5;
  float d = box(p, hs, r);

  // Outside: the image, with a soft shadow under the pane in the darkest ink.
  vec3 c = src(uv);
  float drop = 1.0 - smoothstep(-24.0 * S, 48.0 * S, box(p + vec2(0.0, 18.0 * S), hs, r));
  c = mix(c, uInk[0], 0.28 * drop);
  float inside = clamp(0.5 - d, 0.0, 1.0);
  if (inside <= 0.0) { gl_FragColor = vec4(c, 1.0); return; }

  vec3 g = mOpaque > 0.5 ? vec3(0.0) : backdrop(uv, mBlur * S);
  g = clamp(mix(vec3(luma(g)), g, mSat), 0.0, 1.0);

  float ang = radians(mAng);
  vec2 dir = vec2(sin(ang), cos(ang));
  float len = 2.0 * (abs(hs.x * dir.x) + abs(hs.y * dir.y));
  vec4 bg = inked(grad(dot(p, dir) / len + 0.5));
  g = g * (1.0 - bg.a) + bg.rgb;

  if (mBrushed > 0.5 && fract((p.x + hs.x) / (3.0 * hp)) < 1.0 / 3.0) g = mix(g, vec3(1.0), 20.0 / 255.0);

  float hi = mHiA * smoothstep(-mHiB * S - 0.5, mHiB * S + 0.5, box(p + vec2(0.0, mHiY * hp), hs, r));
  float lo = mLoA * smoothstep(-mLoB * S - 0.5, mLoB * S + 0.5, box(p + vec2(0.0, mLoY * hp), hs, r));
  float glow = mGlowB > 0.0 ? mGlowA * smoothstep(-mGlowB * S, mGlowB * S, d) : 0.0;
  g = mix(g, vec3(1.0), clamp(glow, 0.0, 1.0));
  g = mix(g, vec3(1.0), clamp(lo, 0.0, 1.0));
  g = mix(g, vec3(1.0), clamp(hi, 0.0, 1.0));

  float ring = inside - clamp(0.5 - (d + hp), 0.0, 1.0);
  g = mix(g, vec3(1.0), mBorder * ring);

  gl_FragColor = vec4(mix(c, g, inside), 1.0);
}`,
  },
  {
    id: 'pixel-sort',
    name: 'Pixel sort',
    tag: 'threshold streaks',
    blurb: 'Runs of pixels brighter than the threshold are sorted dark to light, smearing the image into streaks.',
    inks: 'source',
    params: [
      p('threshold', 'Threshold', 0, 1, 0.01, 0.45),
      p('length', 'Length', 20, 400, 5, 180),
      p('direction', 'Direction', 0, 3, 1, 0, ['Down', 'Up', 'Right', 'Left']),
    ],
    body: /* glsl */ `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 dir = uP.z < 0.5 ? vec2(0.0, -1.0) : uP.z < 1.5 ? vec2(0.0, 1.0) : uP.z < 2.5 ? vec2(1.0, 0.0) : vec2(-1.0, 0.0);
  vec2 d = dir * (uP.y * S / 80.0) / uRes;
  vec3 here = src(uv);
  float th = uP.x;
  if (luma(here) < th) { gl_FragColor = vec4(here, 1.0); return; }
  vec3 lo = here, hi = here;
  float llo = luma(here), lhi = llo, back = 0.0, fwd = 0.0;
  bool gb = true, gf = true;
  for (int i = 1; i <= 40; i++) {
    if (gb) {
      vec3 c = src(uv - d * float(i)); float l = luma(c);
      if (l < th) gb = false; else { back += 1.0; if (l < llo) { llo = l; lo = c; } if (l > lhi) { lhi = l; hi = c; } }
    }
    if (gf) {
      vec3 c = src(uv + d * float(i)); float l = luma(c);
      if (l < th) gf = false; else { fwd += 1.0; if (l < llo) { llo = l; lo = c; } if (l > lhi) { lhi = l; hi = c; } }
    }
  }
  float t = (back + 0.5) / (back + fwd + 1.0);
  gl_FragColor = vec4(mix(lo, hi, smoothstep(0.0, 1.0, t)), 1.0);
}`,
  },
  {
    id: 'posterize',
    name: 'Posterize',
    tag: 'flat palette bands',
    blurb: 'Tones collapse into flat bands of palette color, by lightness or by nearest color, with inked edges.',
    inks: 'ramp',
    params: [
      p('bands', 'Bands', 2, 8, 1, 5),
      p('edges', 'Edges', 0, 1, 0.01, 0.5),
      p('match', 'Match', 0, 1, 1, 0, ['Lightness', 'Nearest color']),
    ],
    body: /* glsl */ `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec3 c = src(uv);
  vec3 o;
  if (uP.z < 0.5) {
    float B = max(2.0, min(uP.x, uN));
    float q = clamp(floor(luma(c) * B) / (B - 1.0), 0.0, 1.0);
    o = inkAt(floor(q * (uN - 1.0) + 0.5));
  } else {
    float bd = 1e9;
    o = uInk[0];
    for (int k = 0; k < 8; k++) {
      if (float(k) < uN) { vec3 dd = c - uInk[k]; float dist = dot(dd, dd); if (dist < bd) { bd = dist; o = uInk[k]; } }
    }
  }
  vec2 e = 1.4 * S / uRes;
  float gx = luma(src(uv + vec2(e.x, 0.0))) - luma(src(uv - vec2(e.x, 0.0)));
  float gy = luma(src(uv + vec2(0.0, e.y))) - luma(src(uv - vec2(0.0, e.y)));
  float edge = smoothstep(0.06, 0.18, length(vec2(gx, gy)));
  gl_FragColor = vec4(mix(o, uInk[0], edge * uP.y), 1.0);
}`,
  },
  {
    id: 'film-grain',
    name: 'Film grain',
    tag: '24 fps grain, halation',
    blurb: 'Graded toward the palette, with moving grain, a warm halation around highlights and a soft vignette.',
    inks: 'ramp',
    params: [p('grain', 'Grain', 0, 1, 0.01, 0.55), p('grade', 'Grade', 0, 1, 0.01, 0.6), p('vignette', 'Vignette', 0, 1, 0.01, 0.5)],
    body: /* glsl */ `
void main() {
  float frame = floor(uTime * 24.0);
  vec2 uv = gl_FragCoord.xy / uRes;
  uv += (vec2(hash(vec2(frame, 1.0)), hash(vec2(frame, 7.0))) - 0.5) * 0.0025 * uP.x;
  vec3 c = src(uv);
  vec3 glow = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    glow += max(src(uv + vec2(cos(a), sin(a)) * 9.0 * S / uRes) - 0.62, 0.0);
  }
  c += luma(glow / 8.0) * uInkA * 1.4;
  float l = luma(c);
  c = mix(c, ramp(l), uP.y * 0.85);
  float n = hash(floor(gl_FragCoord.xy / max(1.0, 1.3 * S)) + frame * 13.17) - 0.5;
  c += n * uP.x * 0.3 * (1.0 - 0.5 * l);
  c *= 1.0 - uP.z * 0.8 * smoothstep(0.35, 1.0, length(uv - 0.5) * 1.3);
  gl_FragColor = vec4(c, 1.0);
}`,
  },
  {
    id: 'gradient-map',
    name: 'Gradient map',
    tag: 'tone to palette ramp',
    blurb: 'Every tone is replaced by the palette ramp at the same lightness, smooth or in flat steps.',
    inks: 'ramp',
    params: [
      p('contrast', 'Contrast', 0.5, 2, 0.05, 1.1),
      { ...p('steps', 'Steps', 1, 8, 1, 1), zero: 'Smooth' },
      p('direction', 'Direction', 0, 1, 1, 0, ['Dark to light', 'Light to dark']),
    ],
    body: /* glsl */ `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float l = clamp((luma(src(uv)) - 0.5) * uP.x + 0.5, 0.0, 1.0);
  if (uP.z > 0.5) l = 1.0 - l;
  if (uP.y >= 2.0) l = min(floor(l * uP.y), uP.y - 1.0) / (uP.y - 1.0);
  gl_FragColor = vec4(ramp(l), 1.0);
}`,
  },
  {
    id: 'blur',
    name: 'Blur',
    tag: '32-tap disc blur',
    blurb: 'Softens what it is given, round or streaked one way. Under a print it rounds off hard pixels; on Screen it glows.',
    inks: 'source',
    params: [p('radius', 'Radius', 0, 40, 0.5, 8), p('shape', 'Shape', 0, 2, 1, 0, ['Round', 'Across', 'Down'])],
    body: /* glsl */ `
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float rad = uP.x * S;
  if (rad < 0.5) { gl_FragColor = vec4(src(uv), 1.0); return; }
  vec2 dir = uP.y < 0.5 ? vec2(1.0) : uP.y < 1.5 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  float spin = hash(gl_FragCoord.xy) * TAU;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 32; i++) {
    float a = float(i) * 2.39996 + spin;
    float r = sqrt((float(i) + 0.5) / 32.0) * rad;
    vec2 o = uP.y < 0.5 ? vec2(cos(a), sin(a)) : vec2(cos(a) * 1.4, cos(a) * 1.4);
    acc += src(uv + o * dir * r / uRes);
  }
  gl_FragColor = vec4(acc / 32.0, 1.0);
}`,
  },
  {
    id: 'adjust',
    name: 'Adjust',
    tag: 'exposure, contrast, saturation',
    blurb: 'Plain tone controls, for setting up what the next layer prints from.',
    inks: 'source',
    params: [
      p('exposure', 'Exposure', -1, 1, 0.01, 0),
      p('contrast', 'Contrast', 0.5, 2, 0.01, 1.2),
      p('saturation', 'Saturation', 0, 2, 0.01, 1),
    ],
    body: /* glsl */ `
void main() {
  vec3 c = src(gl_FragCoord.xy / uRes) * exp2(uP.x);
  c = (c - 0.5) * uP.y + 0.5;
  c = mix(vec3(luma(c)), c, uP.z);
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`,
  },
  {
    id: 'lut',
    name: 'LUT',
    tag: '3D color lookup',
    blurb:
      'Grades what it is given through a color lookup table: one of ours, or .cube and .3dl files you load. Loaded LUTs stay in this browser.',
    inks: 'source',
    params: [p('strength', 'Strength', 0, 1, 0.01, 1), p('exposure', 'Exposure in', -1, 1, 0.01, 0)],
    // The table is a 3D grid laid out as uLutN slices side by side (x = red + blue·n,
    // y = green). WebGL 1 has no 3D textures, so read the two blue slices around the
    // color, each bilinear in red and green, and mix them.
    body: /* glsl */ `
uniform sampler2D uLut;
uniform float uLutN;

vec3 look(vec3 c) {
  float n = uLutN;
  vec3 x = clamp(c, 0.0, 1.0) * (n - 1.0);
  float b0 = floor(x.b);
  float b1 = min(b0 + 1.0, n - 1.0);
  float y = (x.g + 0.5) / n;
  vec3 lo = texture2D(uLut, vec2((x.r + 0.5 + b0 * n) / (n * n), y)).rgb;
  vec3 hi = texture2D(uLut, vec2((x.r + 0.5 + b1 * n) / (n * n), y)).rgb;
  return mix(lo, hi, x.b - b0);
}

void main() {
  vec3 c = src(gl_FragCoord.xy / uRes);
  vec3 g = look(c * exp2(uP.y));
  gl_FragColor = vec4(mix(c, g, uP.x), 1.0);
}`,
  },
];

export const fragmentSource = (e: Effect) => PRELUDE + e.body;

export const effectById = (id: string | null) => EFFECTS.find((e) => e.id === id) ?? null;

export type RGB01 = [number, number, number];

export interface Inks {
  /** Up to eight palette colors, darkest first. Pads with the lightest. */
  ramp: string[];
  n: number;
  paper: string;
  /** The two riso inks: the most chromatic color and one far from it in hue. */
  a: string;
  b: string;
}

const hueGap = (x: number, y: number) => {
  const d = Math.abs(x - y) % 360;
  return d > 180 ? 360 - d : d;
};

/** Picks the inks each effect prints with from any palette of one or more colors. */
export function inksFrom(colors: string[]): Inks {
  let hexes = [...new Set(colors.map((c) => c.toUpperCase()))];
  if (hexes.length === 1) hexes = [mix(hexes[0], '#000000', 0.7), hexes[0], mix(hexes[0], '#FFFFFF', 0.8)];
  const sorted = [...hexes].sort((x, y) => oklch(x).l - oklch(y).l);
  const ramp =
    sorted.length <= 8 ? sorted : Array.from({ length: 8 }, (_, i) => sorted[Math.round((i * (sorted.length - 1)) / 7)]);
  const n = ramp.length;
  const lightest = sorted[sorted.length - 1];
  const darkest = sorted[0];
  const paper = oklch(lightest).l > 0.88 ? lightest : mix(lightest, '#F6F3EC', 0.7);

  const inkable = sorted.filter((h) => h !== lightest);
  const byChroma = [...inkable].sort((x, y) => oklch(y).c - oklch(x).c);
  let a = byChroma[0] ?? darkest;
  let b: string | undefined;
  if (oklch(a).c < 0.04) {
    a = darkest;
    b = sorted[Math.floor(sorted.length / 2)];
  } else {
    const ha = oklch(a).h;
    b = byChroma.find((h) => h !== a && oklch(h).c > 0.04 && hueGap(oklch(h).h, ha) > 50);
    b ??= a === darkest ? sorted[Math.floor(sorted.length / 2)] : darkest;
  }
  if (b === a) b = darkest === a ? lightest : darkest;
  return { ramp: [...ramp, ...Array(8 - n).fill(ramp[n - 1])], n, paper, a, b };
}

export const rgb01 = (hex: string): RGB01 => hexToRgb(hex).map((v) => v / 255) as RGB01;

/** The inks an effect uses, for the panel's swatches. */
export function inksFor(e: Effect, inks: Inks): string[] {
  const ramp = inks.ramp.slice(0, inks.n);
  if (e.inks === 'duo') return [inks.paper, ramp[0]];
  if (e.inks === 'riso') return [inks.paper, inks.a, inks.b];
  return ramp;
}
