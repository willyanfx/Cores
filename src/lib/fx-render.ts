import { BLEND_FRAGMENT, EFFECTS, GLYPHS, VERTEX, fragmentSource, rgb01, type Effect, type Inks } from './effects';
import { BANDS, SHAPE, SIZE, logoRamp } from './logo';
import { oklch } from './color';
import { DEFAULT_LOOK, builtInLut, identityLut, type PackedLut } from './lut';

/**
 * Browser-side runner for the effects page. One WebGL context draws every effect;
 * each view copies its frame out to its own 2D canvas, so a gallery of live
 * thumbnails costs one context, not one each. Layers render to textures and feed
 * the next layer, with the last pass drawn to screen. Client-side only.
 */

/** Source frames are drawn at this size (4:5), the same shape as every view. */
export const SRC_W = 720;
export const SRC_H = 900;
/** One loop of the scene, in seconds. */
export const LOOP = 8;

interface Program {
  prog: WebGLProgram;
  loc: Record<string, WebGLUniformLocation | null>;
}

const UNIFORMS = ['uTex', 'uGlyphs', 'uRes', 'uTime', 'uInk', 'uN', 'uPaper', 'uInkA', 'uInkB', 'uP', 'uLut', 'uLutN'];
const BLEND_UNIFORMS = ['uBase', 'uTop', 'uRes', 'uMix', 'uMode'];

interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
}

/** One layer as the renderer needs it. `blend` indexes BLENDS; `mix` is 0–1. */
export interface RenderLayer {
  effect: Effect;
  values: number[];
  mix: number;
  blend: number;
  /** The LUT effect's table id. */
  lut?: string;
}

/** Finds a loaded LUT's table by id; built-in looks are found without it. */
export type LutSource = (id: string) => PackedLut | null;

function link(gl: WebGLRenderingContext, vs: WebGLShader, fs: WebGLShader, label: string, uniforms: string[]): Program | null {
  const prog = gl.createProgram()!;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.bindAttribLocation(prog, 0, 'aPos');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    console.error(`[effects] ${label} failed to link:\n${gl.getProgramInfoLog(prog)}`);
    return null;
  }
  const loc: Program['loc'] = {};
  for (const u of uniforms) loc[u] = gl.getUniformLocation(prog, u === 'uInk' ? 'uInk[0]' : u);
  return { prog, loc };
}

function compile(gl: WebGLRenderingContext, type: number, source: string, label: string): WebGLShader | null {
  const sh = gl.createShader(type)!;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    console.error(`[effects] ${label} failed to compile:\n${gl.getShaderInfoLog(sh)}`);
    return null;
  }
  return sh;
}

function texture(gl: WebGLRenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** The ten glyphs side by side, white on black, one square cell each. */
function glyphAtlas(): HTMLCanvasElement {
  // Small cells (close to the size they print at) and wide, heavy glyphs, so they
  // still read once scaled down without mipmaps.
  const cell = 24;
  const c = document.createElement('canvas');
  c.width = cell * GLYPHS.length;
  c.height = cell;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 1.2;
  ctx.font = `600 ${cell * 0.92}px "IBM Plex Mono", ui-monospace, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  [...GLYPHS].forEach((g, i) => {
    ctx.save();
    ctx.translate(i * cell + cell / 2, cell / 2 + cell * 0.04);
    ctx.scale(1.45, 1);
    ctx.fillText(g, 0, 0);
    ctx.strokeText(g, 0, 0);
    ctx.restore();
  });
  return c;
}

export class FxRenderer {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext;
  private programs = new Map<string, Program>();
  private blendProg: Program | null = null;
  private targets = new Map<string, Target[]>();
  private srcTex: WebGLTexture;
  private glyphTex: WebGLTexture;
  private inks: Inks | null = null;
  private lutSource: LutSource = () => null;
  /** One texture per table in use, keyed by id, remembering which table it holds. */
  private lutTex = new Map<string, { tex: WebGLTexture; lut: PackedLut }>();

  /** Throws when WebGL is unavailable. */
  constructor() {
    this.canvas = document.createElement('canvas');
    const gl = this.canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, alpha: false });
    if (!gl) throw new Error('WebGL is not available');
    this.gl = gl;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    const vs = compile(gl, gl.VERTEX_SHADER, VERTEX, 'vertex shader');
    for (const e of EFFECTS) {
      const fs = compile(gl, gl.FRAGMENT_SHADER, fragmentSource(e), e.name);
      const prog = vs && fs ? link(gl, vs, fs, e.name, UNIFORMS) : null;
      if (prog) this.programs.set(e.id, prog);
    }
    const bfs = compile(gl, gl.FRAGMENT_SHADER, BLEND_FRAGMENT, 'layer blend');
    this.blendProg = vs && bfs ? link(gl, vs, bfs, 'layer blend', BLEND_UNIFORMS) : null;
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    this.srcTex = texture(gl);
    this.glyphTex = texture(gl);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphAtlas());
  }

  /** Rebuilds the glyph atlas, for once the mono font has loaded. */
  refreshGlyphs() {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, glyphAtlas());
  }

  get ready() {
    return this.programs.size === EFFECTS.length && !!this.blendProg;
  }

  setInks(inks: Inks) {
    this.inks = inks;
  }

  setLutSource(source: LutSource) {
    this.lutSource = source;
  }

  /**
   * The texture for a LUT id: a built-in look, a loaded table, or the identity when the
   * id isn't in this browser (a shared link, a table since removed), so the layer
   * passes its input through instead of failing.
   */
  private lutFor(id = DEFAULT_LOOK): { tex: WebGLTexture; n: number } {
    const lut = builtInLut(id) ?? this.lutSource(id) ?? identityLut();
    const key = lut === identityLut() ? '' : id;
    let hit = this.lutTex.get(key);
    if (!hit || hit.lut !== lut) {
      const gl = this.gl;
      const tex = hit?.tex ?? texture(gl);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      // Typed-array rows go up as written: the global flip is for images and canvases.
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, lut.n * lut.n, lut.n, 0, gl.RGBA, gl.UNSIGNED_BYTE, lut.rgba);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      hit = { tex, lut };
      this.lutTex.set(key, hit);
    }
    return { tex: hit.tex, n: hit.lut.n };
  }

  /** Frees a loaded table's texture, after it is removed or replaced. */
  forgetLut(id: string) {
    const hit = this.lutTex.get(id);
    if (hit) this.gl.deleteTexture(hit.tex);
    this.lutTex.delete(id);
  }

  /** Uploads the current source frame. */
  setSource(frame: TexImageSource) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.srcTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame);
  }

  /** Grows the shared drawing buffer to fit a view; it never shrinks, so views of any size share it. */
  private fit(w: number, h: number) {
    if (this.canvas.width < w || this.canvas.height < h) {
      this.canvas.width = Math.max(this.canvas.width, w);
      this.canvas.height = Math.max(this.canvas.height, h);
    }
  }

  /**
   * Three w×h render targets per size: two to ping-pong layer outputs and one for an
   * effect's raw output while it is blended. Kept per size, so the stage, the cards
   * and a PNG export each reuse their own; the oldest size is dropped past four.
   */
  private targetsFor(w: number, h: number): Target[] {
    const key = `${w}x${h}`;
    const hit = this.targets.get(key);
    if (hit) {
      this.targets.delete(key);
      this.targets.set(key, hit);
      return hit;
    }
    const gl = this.gl;
    const made = Array.from({ length: 3 }, () => {
      const tex = texture(gl);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fb };
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.targets.set(key, made);
    while (this.targets.size > 4) {
      const [oldest, list] = this.targets.entries().next().value!;
      for (const t of list) {
        gl.deleteFramebuffer(t.fb);
        gl.deleteTexture(t.tex);
      }
      this.targets.delete(oldest);
    }
    return made;
  }

  /** Renders `effect` alone at w×h and copies it onto `out` (sized to match). */
  draw(effect: Effect, values: number[], w: number, h: number, time: number, out: CanvasRenderingContext2D) {
    this.drawStack([{ effect, values, mix: 1, blend: 0 }], w, h, time, out);
  }

  /**
   * Renders a stack of layers at w×h, top to bottom: each effect reads the result of
   * the one before (the first reads the source), is blended over it, and the last
   * pass lands on screen to be copied onto `out`. An empty stack shows the source.
   */
  drawStack(layers: RenderLayer[], w: number, h: number, time: number, out: CanvasRenderingContext2D) {
    if (!this.inks || !this.blendProg) return;
    const gl = this.gl;
    this.fit(w, h);
    gl.viewport(0, 0, w, h);
    const live = layers.filter((l) => this.programs.has(l.effect.id) && l.mix > 0);
    if (!live.length) {
      this.blend(this.srcTex, this.srcTex, 0, 0, w, h, null);
      out.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h);
      return;
    }
    const [a, b, tmp] = this.targetsFor(w, h);
    let input = this.srcTex;
    let next = a;

    live.forEach((l, i) => {
      const last = i === live.length - 1;
      const dest = last ? null : next;
      if (l.blend === 0 && l.mix >= 1) this.pass(l, input, w, h, time, dest);
      else {
        this.pass(l, input, w, h, time, tmp);
        this.blend(input, tmp.tex, l.mix, l.blend, w, h, dest);
      }
      if (dest) {
        input = dest.tex;
        next = dest === a ? b : a;
      }
    });
    // The view sits in the bottom-left of the drawing buffer, which is the bottom of the image.
    out.drawImage(this.canvas, 0, this.canvas.height - h, w, h, 0, 0, w, h);
  }

  private blend(base: WebGLTexture, top: WebGLTexture, mixAmt: number, mode: number, w: number, h: number, dest: Target | null) {
    const gl = this.gl;
    const { prog, loc } = this.blendProg!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dest?.fb ?? null);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, base);
    gl.uniform1i(loc.uBase, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, top);
    gl.uniform1i(loc.uTop, 1);
    gl.uniform2f(loc.uRes, w, h);
    gl.uniform1f(loc.uMix, mixAmt);
    gl.uniform1f(loc.uMode, mode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** One effect, reading `input`, drawn into `dest` (or the screen). */
  private pass(layer: RenderLayer, input: WebGLTexture, w: number, h: number, time: number, dest: Target | null) {
    const prog = this.programs.get(layer.effect.id)!;
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dest?.fb ?? null);
    gl.useProgram(prog.prog);
    const { loc } = prog;
    const inks = this.inks!;
    const values = layer.values;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, input);
    gl.uniform1i(loc.uTex, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.glyphTex);
    gl.uniform1i(loc.uGlyphs, 1);
    gl.uniform2f(loc.uRes, w, h);
    gl.uniform1f(loc.uTime, time);
    gl.uniform3fv(loc.uInk, new Float32Array(inks.ramp.flatMap(rgb01)));
    gl.uniform1f(loc.uN, inks.n);
    gl.uniform3fv(loc.uPaper, rgb01(inks.paper));
    gl.uniform3fv(loc.uInkA, rgb01(inks.a));
    gl.uniform3fv(loc.uInkB, rgb01(inks.b));
    const v = [...values, 0, 0, 0, 0].slice(0, 4);
    gl.uniform4f(loc.uP, v[0], v[1], v[2], v[3]);
    if (layer.effect.id === 'lut') {
      gl.activeTexture(gl.TEXTURE2);
      const { tex, n } = this.lutFor(layer.lut);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(loc.uLut, 2);
      gl.uniform1f(loc.uLutN, n);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/* ------------------------------------------------------------------ sources */

export type SourceKind = 'scene' | 'mark' | 'upload';

const byL = (hexes: string[]) => [...new Set(hexes)].sort((a, b) => oklch(a).l - oklch(b).l);
const byC = (hexes: string[]) => [...hexes].sort((a, b) => oklch(b).c - oklch(a).c);

/**
 * A palette landscape that loops every LOOP seconds: a sky in the light inks, a lit
 * sphere, drifting glows and layered hills stepping down to the darkest ink. Built for
 * the effects to have soft gradients, hard edges and tonal range to work on.
 */
export function drawScene(ctx: CanvasRenderingContext2D, colors: string[], t: number) {
  const w = SRC_W;
  const h = SRC_H;
  const ph = (t / LOOP) * Math.PI * 2;
  const L = byL(colors);
  const at = (f: number) => L[Math.min(L.length - 1, Math.max(0, Math.round(f * (L.length - 1))))];
  const vivid = byC(L.slice(1, -1).length ? L.slice(1, -1) : L);

  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.75);
  sky.addColorStop(0, at(1));
  sky.addColorStop(1, at(0.62));
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // Drifting glows
  for (let i = 0; i < 3; i++) {
    const a = ph + (i * Math.PI * 2) / 3;
    const x = w * (0.5 + 0.34 * Math.cos(a));
    const y = h * (0.3 + 0.12 * Math.sin(a * 2));
    const r = w * (0.42 + 0.08 * i);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, vivid[i % vivid.length] + 'CC');
    g.addColorStop(1, vivid[i % vivid.length] + '00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Lit sphere
  const sx = w * 0.6 + Math.cos(ph) * w * 0.06;
  const sy = h * 0.34 + Math.sin(ph) * h * 0.035;
  const sr = w * 0.27;
  const sg = ctx.createRadialGradient(sx - sr * 0.4, sy - sr * 0.45, sr * 0.05, sx, sy, sr);
  sg.addColorStop(0, at(1));
  sg.addColorStop(0.45, vivid[0]);
  sg.addColorStop(1, at(0.12));
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(sx, sy, sr, 0, Math.PI * 2);
  ctx.fill();

  // Rings around it
  ctx.lineWidth = 3;
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = at(0.85 - i * 0.2) + 'AA';
    ctx.beginPath();
    ctx.ellipse(sx, sy, sr * (1.35 + i * 0.16), sr * (0.28 + i * 0.04), -0.32 + Math.sin(ph) * 0.05, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Hills, back to front, darkening
  const layers = 4;
  for (let i = 0; i < layers; i++) {
    const base = h * (0.56 + i * 0.11);
    const amp = h * (0.05 + i * 0.012);
    const k = i + 1;
    const col = at(0.55 - (i / (layers - 1)) * 0.55);
    const g = ctx.createLinearGradient(0, base - amp, 0, h);
    g.addColorStop(0, col);
    g.addColorStop(1, at(Math.max(0, 0.4 - i * 0.14)));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 6) {
      const u = x / w;
      const y =
        base +
        Math.sin(u * Math.PI * (2 + i) + ph * (k % 2 ? 1 : -1) + i) * amp +
        Math.sin(u * Math.PI * (5 + i * 2) - ph * 2) * amp * 0.25;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(w, h);
    ctx.closePath();
    ctx.fill();
  }
}

const shape = typeof Path2D === 'undefined' ? null : new Path2D(SHAPE);
const bandPaths =
  typeof Path2D === 'undefined'
    ? []
    : BANDS.map((pts) => {
        const p = new Path2D();
        pts.split(' ').forEach((pair, i) => {
          const [x, y] = pair.split(',').map(Number);
          if (i) p.lineTo(x, y);
          else p.moveTo(x, y);
        });
        p.closePath();
        return p;
      });

/** The Cores mark in the palette, turning gently over a soft glow. */
export function drawMark(ctx: CanvasRenderingContext2D, colors: string[], t: number) {
  const w = SRC_W;
  const h = SRC_H;
  const ph = (t / LOOP) * Math.PI * 2;
  const L = byL(colors);
  const ramp = logoRamp(colors);

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, L[L.length - 1]);
  bg.addColorStop(1, L[Math.max(0, L.length - 2)]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.7);
  glow.addColorStop(0, byC(L)[0] + '99');
  glow.addColorStop(1, byC(L)[0] + '00');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  if (!shape) return;
  const size = w * 0.68 * (1 + Math.sin(ph) * 0.03);
  ctx.save();
  ctx.translate(w / 2, h / 2 + Math.sin(ph * 2) * 8);
  ctx.rotate(Math.sin(ph) * 0.1);
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 50;
  ctx.shadowOffsetY = 24;
  ctx.scale(size / SIZE, size / SIZE);
  ctx.translate(-SIZE / 2, -SIZE / 2);
  ctx.fillStyle = ramp.ground;
  ctx.fill(shape);
  ctx.shadowColor = 'transparent';
  ctx.clip(shape);
  bandPaths.forEach((p, i) => {
    ctx.fillStyle = ramp.bands[i];
    ctx.fill(p);
  });
  ctx.restore();
}

/** Draws an image or video frame to cover the source canvas. */
export function drawCover(ctx: CanvasRenderingContext2D, media: HTMLImageElement | HTMLVideoElement) {
  const mw = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const mh = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (!mw || !mh) return;
  const s = Math.max(SRC_W / mw, SRC_H / mh);
  const dw = mw * s;
  const dh = mh * s;
  ctx.drawImage(media, (SRC_W - dw) / 2, (SRC_H - dh) / 2, dw, dh);
}
