/**
 * Logo artwork from an uploaded file, shared by the brand lab and the studio. Client-side only.
 */
export interface Art {
  /** The artwork as a data URL, trimmed to its own bounds. */
  src: string;
  /** The same image, used as a one-color mask. */
  mask: string;
  /** Width over height. */
  ratio: number;
}

// Symbol and logo artwork, kept in its original colors and also used as a one-color mask.
// An opaque image has its background knocked out first, so both versions sit on any ground.
const load = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

export async function readArt(file: File): Promise<Art> {
  if (file.type === 'image/svg+xml' || file.name.endsWith('.svg')) {
    const text = await file.text();
    const src = `data:image/svg+xml,${encodeURIComponent(text)}`;
    const img = await load(src);
    let ratio = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0;
    if (!ratio) {
      const box = text.match(/viewBox=["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)/);
      ratio = box ? +box[1] / +box[2] : 1;
    }
    return { src, mask: src, ratio };
  }

  const url = URL.createObjectURL(file);
  const img = await load(url).finally(() => URL.revokeObjectURL(url));
  const scale = Math.min(1, 1024 / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale);
  const h = Math.round(img.naturalHeight * scale);
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h);
  const d = px.data;
  const lum = (i: number) => (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255;

  let opaque = true;
  for (let i = 3; i < d.length; i += 28) {
    if (d[i] < 250) {
      opaque = false;
      break;
    }
  }

  if (opaque) {
    // Background is whatever the corners agree on; distance from it becomes alpha.
    const corners = [0, (w - 1) * 4, (h - 1) * w * 4, (h * w - 1) * 4];
    const bg = corners.reduce((s, i) => s + lum(i), 0) / 4;
    for (let i = 0; i < d.length; i += 4) {
      d[i + 3] = Math.min(255, Math.max(0, (Math.abs(lum(i) - bg) - 0.08) * 1.6 * 255));
    }
  }

  // Trim empty margins so the artwork sits on its own bounds.
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 10) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) [x0, y0, x1, y1] = [0, 0, w - 1, h - 1];
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const out = Object.assign(document.createElement('canvas'), { width: cw, height: ch });
  out.getContext('2d')!.putImageData(px, -x0, -y0);
  const src = out.toDataURL('image/png');
  return { src, mask: src, ratio: cw / ch };
}
