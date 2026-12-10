/** WCAG 2.x colour maths and PNG pixel access — pure, deterministic. */
import { PNG } from "pngjs";

export type RGB = [number, number, number];

export function parseHex(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`invalid colour "${hex}" (expected #rrggbb)`);
  const v = m[1]!;
  return [0, 2, 4].map((o) => parseInt(v.slice(o, o + 2), 16)) as RGB;
}

const lin = (c8: number) => {
  const c = c8 / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** WCAG relative luminance of an 8-bit sRGB colour. */
export function luminance([r, g, b]: RGB): number {
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(l1: number, l2: number): number {
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The luminance at which black and white text have equal contrast (≈0.179): above it a
 * background reads as light, below as dark.
 */
export const LUMINANCE_PIVOT = Math.sqrt(1.05 * 0.05) - 0.05;

export interface Raster {
  width: number;
  height: number;
  data: Buffer; // RGBA 8-bit
}

export function decodePng(bytes: Buffer): Raster {
  const png = PNG.sync.read(bytes);
  return { width: png.width, height: png.height, data: png.data };
}

export function pixel(r: Raster, x: number, y: number): RGB {
  const i = (y * r.width + x) * 4;
  return [r.data[i]!, r.data[i + 1]!, r.data[i + 2]!];
}

/** Mean relative luminance of a rectangle (averaged in linear light). */
export function meanLuminance(r: Raster, x0: number, y0: number, x1: number, y1: number): number {
  let sum = 0;
  let n = 0;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(r.height, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(r.width, Math.ceil(x1)); x++) {
      sum += luminance(pixel(r, x, y));
      n++;
    }
  }
  return n ? sum / n : 0;
}

/** The value at fraction `p` (0..1) of a sorted copy of `values`. */
export function percentile(values: number[], p: number): number {
  if (!values.length) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]!;
}
