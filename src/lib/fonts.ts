/**
 * Type pairings and Google Fonts loading, shared by the brand studio and the
 * design system page. The loaders run in the browser only.
 */

export interface Pairing {
  name: string;
  heading: string;
  body: string;
  weight: number;
  track: number;
}

// A display face for headlines and the wordmark, a body face for everything else.
export const PAIRINGS: Pairing[] = [
  { name: 'Schibsted Grotesk', heading: 'Schibsted Grotesk', body: 'Schibsted Grotesk', weight: 500, track: -0.035 },
  { name: 'Fraunces + DM Sans', heading: 'Fraunces', body: 'DM Sans', weight: 500, track: -0.02 },
  { name: 'Instrument Serif + DM Sans', heading: 'Instrument Serif', body: 'DM Sans', weight: 400, track: -0.01 },
  { name: 'Unbounded + Onest', heading: 'Unbounded', body: 'Onest', weight: 600, track: -0.04 },
  { name: 'Space Grotesk + Inter', heading: 'Space Grotesk', body: 'Inter', weight: 600, track: -0.03 },
  { name: 'Playfair Display + Source Sans 3', heading: 'Playfair Display', body: 'Source Sans 3', weight: 600, track: -0.015 },
  { name: 'Syne + Manrope', heading: 'Syne', body: 'Manrope', weight: 700, track: -0.03 },
  { name: 'Bricolage Grotesque + Figtree', heading: 'Bricolage Grotesque', body: 'Figtree', weight: 700, track: -0.035 },
  { name: 'DM Sans', heading: 'DM Sans', body: 'DM Sans', weight: 600, track: -0.03 },
];

// Suggestions for the family fields; any Google Fonts family name works.
export const GOOGLE_FONTS = [
  ...new Set([
    ...PAIRINGS.flatMap((p) => [p.heading, p.body]),
    'Archivo', 'Barlow', 'Bebas Neue', 'Cormorant Garamond', 'DM Serif Display', 'Epilogue', 'Geist', 'IBM Plex Sans',
    'IBM Plex Serif', 'Instrument Sans', 'Inter Tight', 'Libre Caslon Text', 'Lora', 'Montserrat', 'Newsreader',
    'Outfit', 'Plus Jakarta Sans', 'Poppins', 'Public Sans', 'Rubik', 'Sora', 'Space Mono', 'Urbanist', 'Work Sans',
  ]),
].sort();

/** A family name quoted for CSS. */
export const cssFamily = (family: string) => `"${family.replace(/["\\]/g, '\\$&')}"`;

/** Families already on the page. Add to it when a face is loaded another way. */
export const loaded = new Set<string>();

// Google serves a family only for weights it has, so ask for the widest range first and narrow down.
const AXES = ['wght@100..900', 'wght@200..900', 'wght@300..900', 'wght@400..900', 'wght@200..800', 'wght@300..800',
  'wght@400..800', 'wght@300..700', 'wght@400..700', 'wght@400;700', ''];

/** The stylesheet URL for a family with a given axis, as used by loadGoogle. */
export const googleHref = (family: string, axis = '') =>
  `https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}${axis ? `:${axis}` : ''}&display=swap`;

const sheet = (href: string) =>
  new Promise<string | null>((resolve) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href });
    link.onload = () => resolve(href);
    link.onerror = () => {
      link.remove();
      resolve(null);
    };
    document.head.append(link);
  });

/** Load a Google Fonts family; resolves to the stylesheet URL that worked, or null. */
export async function loadGoogleHref(family: string): Promise<string | null> {
  for (const axis of AXES) {
    const href = await sheet(googleHref(family, axis));
    if (href) {
      loaded.add(family);
      return href;
    }
  }
  return null;
}

/** Load a Google Fonts family; true when it is available. */
export async function loadGoogle(family: string): Promise<boolean> {
  if (loaded.has(family)) return true;
  return (await loadGoogleHref(family)) !== null;
}
