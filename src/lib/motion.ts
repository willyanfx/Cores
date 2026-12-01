/**
 * Eight motion approaches for the Soft scale cards. Each card takes one in
 * turn and plays it in its own color. Easings are real CSS values: cubic
 * curves as cubic-bezier(), the spring and the bounce as linear() sampled
 * from their equations, so the demo, the curve and the copy value agree.
 */

export type Demo = 'switch' | 'curve' | 'drop' | 'stagger';

export interface Motion {
  key: string;
  name: string;
  line: string;
  demo: Demo;
  /** CSS easing for the demo and the copy button. */
  easing: string;
  /** Time for one move, in ms. */
  ms: number;
  /** Delay between items, stagger only. */
  stepMs?: number;
  /** Parameter rows shown on the card. */
  params: [string, string][];
  /** Where it fits, one per footer row. */
  uses: [string, string, string, string, string];
  /** Progress over time, 0–1 on both axes, for drawing the curve. */
  points: [number, number][];
}

const round = (n: number) => Math.round(n * 1000) / 1000;

const cubic = (x1: number, y1: number, x2: number, y2: number) => {
  // Sample the Bézier by its parameter; close enough for a 120px drawing.
  const pts: [number, number][] = [];
  for (let i = 0; i <= 40; i++) {
    const t = i / 40;
    const u = 1 - t;
    const x = 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3;
    const y = 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3;
    pts.push([round(x), round(y)]);
  }
  return pts;
};

/** Damped spring from rest to 1: m·x'' = −k(x − 1) − c·x'. */
function spring(stiffness: number, damping: number, mass: number, seconds: number) {
  const pts: [number, number][] = [];
  const n = 48;
  const dt = 1 / 2000;
  let x = 0;
  let v = 0;
  let t = 0;
  for (let i = 0; i <= n; i++) {
    const target = (i / n) * seconds;
    while (t < target) {
      const a = (-stiffness * (x - 1) - damping * v) / mass;
      v += a * dt;
      x += v * dt;
      t += dt;
    }
    pts.push([round(i / n), round(i === n ? 1 : x)]);
  }
  return pts;
}

/** Ball dropped onto the floor, each bounce losing energy. */
function bounce() {
  const out = (t: number) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
    if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
    return n1 * (t -= 2.625 / d1) * t + 0.984375;
  };
  return Array.from({ length: 61 }, (_, i) => [round(i / 60), round(out(i / 60))] as [number, number]);
}

const linearFn = (pts: [number, number][]) => `linear(${pts.map(([x, y]) => `${y} ${round(x * 100)}%`).join(', ')})`;

const springPts = spring(400, 28, 1, 0.5);
const bouncePts = bounce();

export const MOTIONS: Motion[] = [
  {
    key: 'spring',
    name: 'spring',
    line: 'settles with a little give.',
    demo: 'switch',
    easing: linearFn(springPts),
    ms: 500,
    params: [
      ['stiffness', '400'],
      ['damping', '28'],
      ['mass', '1'],
    ],
    uses: ['switches', 'pressed buttons', 'drag release', 'sorting a list', 'sheets snapping open'],
    points: springPts,
  },
  {
    key: 'linear',
    name: 'linear',
    line: 'the same speed start to end.',
    demo: 'curve',
    easing: 'linear',
    ms: 900,
    params: [
      ['timing', 'linear'],
      ['duration', '900ms'],
      ['pace', 'constant'],
    ],
    uses: ['spinners', 'progress bars', 'loading shimmer', 'scrolling tickers', 'timers'],
    points: [
      [0, 0],
      [1, 1],
    ],
  },
  {
    key: 'ease-in',
    name: 'ease in',
    line: 'gathers speed as it leaves.',
    demo: 'curve',
    easing: 'cubic-bezier(0.4, 0, 1, 1)',
    ms: 180,
    params: [
      ['timing', 'ease-in'],
      ['duration', '180ms'],
      ['pace', 'speeds up'],
    ],
    uses: ['closing menus', 'dismissed toasts', 'dialogs leaving', 'hiding tooltips', 'removed rows'],
    points: cubic(0.4, 0, 1, 1),
  },
  {
    key: 'ease-out',
    name: 'ease out',
    line: 'lands quickly, then eases off.',
    demo: 'curve',
    easing: 'cubic-bezier(0, 0, 0.2, 1)',
    ms: 240,
    params: [
      ['timing', 'ease-out'],
      ['duration', '240ms'],
      ['pace', 'slows down'],
    ],
    uses: ['opening menus', 'dialogs arriving', 'toasts appearing', 'side panels', 'popovers'],
    points: cubic(0, 0, 0.2, 1),
  },
  {
    key: 'ease-in-out',
    name: 'ease in-out',
    line: 'gentle at both ends.',
    demo: 'curve',
    easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
    ms: 300,
    params: [
      ['timing', 'ease-in-out'],
      ['duration', '300ms'],
      ['pace', 'quickest mid-way'],
    ],
    uses: ['sliding tab markers', 'carousel pages', 'accordions', 'layout changes', 'scroll to section'],
    points: cubic(0.4, 0, 0.2, 1),
  },
  {
    key: 'overshoot',
    name: 'overshoot',
    line: 'goes past the mark and comes back.',
    demo: 'curve',
    easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
    ms: 320,
    params: [
      ['curve', '0.34, 1.56, 0.64, 1'],
      ['duration', '320ms'],
      ['peak', '+10%'],
    ],
    uses: ['badges popping in', 'likes and hearts', 'success ticks', 'floating buttons', 'selected chips'],
    points: cubic(0.34, 1.56, 0.64, 1),
  },
  {
    key: 'bounce',
    name: 'gravity bounce',
    line: 'drops, then bounces to rest.',
    demo: 'drop',
    easing: linearFn(bouncePts),
    ms: 700,
    params: [
      ['timing', 'bounce out'],
      ['duration', '700ms'],
      ['bounces', '3, each smaller'],
    ],
    uses: ['dropped items', 'a ringing bell', 'empty states', 'added to cart', 'onboarding moments'],
    points: bouncePts,
  },
  {
    key: 'stagger',
    name: 'stagger',
    line: 'each item a beat after the last.',
    demo: 'stagger',
    easing: 'cubic-bezier(0, 0, 0.2, 1)',
    ms: 220,
    stepMs: 45,
    params: [
      ['each item', '220ms'],
      ['delay', '45ms apart'],
      ['timing', 'ease-out'],
    ],
    uses: ['list entrances', 'card grids', 'menu items', 'search results', 'onboarding steps'],
    points: cubic(0, 0, 0.2, 1),
  },
];

/** SVG path for a curve drawn in a w×h box, y up, with room for overshoot. */
export function curvePath(points: [number, number][], w = 120, h = 44, pad = 6): string {
  const lo = Math.min(0, ...points.map((p) => p[1]));
  const hi = Math.max(1, ...points.map((p) => p[1]));
  const sx = (x: number) => round(pad + x * (w - 2 * pad));
  const sy = (y: number) => round(h - pad - ((y - lo) / (hi - lo)) * (h - 2 * pad));
  return points.map(([x, y], i) => `${i ? 'L' : 'M'}${sx(x)} ${sy(y)}`).join(' ');
}
