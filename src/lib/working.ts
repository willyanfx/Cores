/**
 * The working palette: the one palette the visitor has picked, carried across every view.
 * Kept in localStorage so the library, the palette page, the brand lab and the studio agree on it.
 * Client-side only.
 */
export interface Working {
  /** The library palette it came from, or '' for colors made from scratch in the brand lab. */
  id: string;
  title: string;
  colors: string[];
  /** Changed in the brand lab or studio since it was picked. */
  edited?: boolean;
}

/** Title for colors made in the brand lab with no library palette behind them. */
export const SCRATCH_TITLE = 'Brand lab colors';

/** The title a palette gets once edited. */
export const editedTitle = (w: Pick<Working, 'id' | 'title'>) =>
  w.id ? `${w.title.replace(/, edited$/, '')}, edited` : w.title;

/** Same colors, ignoring order and case. */
export function sameColors(a: string[], b: string[]): boolean {
  const norm = (l: string[]) => [...new Set(l.map((c) => c.toUpperCase()))].sort().join();
  return norm(a) === norm(b);
}

const KEY = 'cores-palette';
export const WORKING_EVENT = 'cores:palette';

function valid(w: unknown): w is Working {
  if (!w || typeof w !== 'object') return false;
  const o = w as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    typeof o.title === 'string' &&
    Array.isArray(o.colors) &&
    o.colors.length > 0 &&
    o.colors.every((c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) &&
    (o.edited === undefined || typeof o.edited === 'boolean')
  );
}

export function getWorking(): Working | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return valid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function setWorking(w: Working): void {
  if (!valid(w)) return;
  const prev = getWorking();
  try {
    localStorage.setItem(KEY, JSON.stringify(w));
  } catch {}
  if (prev?.id === w.id && prev.title === w.title && !!prev.edited === !!w.edited && prev.colors.join() === w.colors.join())
    return;
  window.dispatchEvent(new CustomEvent<Working>(WORKING_EVENT, { detail: w }));
}

/** Calls `fn` now and whenever the working palette changes, here or in another tab. */
export function onWorking(fn: (w: Working | null) => void): void {
  fn(getWorking());
  window.addEventListener(WORKING_EVENT, () => fn(getWorking()));
  window.addEventListener('storage', (e) => {
    if (e.key === KEY) fn(getWorking());
  });
}
