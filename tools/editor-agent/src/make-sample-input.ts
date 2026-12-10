/**
 * Writes a deterministic sample input set (same contract as the real `input/` folder) so the
 * editor can be exercised end to end before real approved inputs exist.
 *
 *   npm run sample -- [--out <dir>] [--font-dir <dir with IBMPlexSansArabic-*.ttf>]
 *
 * Images are drawn procedurally (no randomness); composite.png is exactly
 * background + shadow + product, as an approved composite would be.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PNG } from "pngjs";
import { REPO_ROOT } from "./mcp.js";

const W = 1080;
const H = 1920;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const outDir = path.resolve(arg("--out") ?? path.join(REPO_ROOT, "tools/editor-agent/sample/input"));
const fontDir = arg("--font-dir") ?? path.join(os.homedir(), "Library/Fonts");

type RGBA = [number, number, number, number];
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

function canvas(): Float32Array {
  return new Float32Array(W * H * 4); // straight-alpha RGBA 0..1
}

function writePng(file: string, px: Float32Array): void {
  const png = new PNG({ width: W, height: H });
  for (let i = 0; i < px.length; i++) png.data[i] = Math.round(clamp(px[i]!) * 255);
  fs.writeFileSync(file, PNG.sync.write(png));
}

/** Source-over of `top` onto `bottom` (straight alpha). */
function over(bottom: Float32Array, top: Float32Array): Float32Array {
  const out = canvas();
  for (let i = 0; i < out.length; i += 4) {
    const ta = top[i + 3]!;
    const ba = bottom[i + 3]!;
    const a = ta + ba * (1 - ta);
    for (let c = 0; c < 3; c++) {
      out[i + c] = a > 0 ? (top[i + c]! * ta + bottom[i + c]! * ba * (1 - ta)) / a : 0;
    }
    out[i + 3] = a;
  }
  return out;
}

const hex = (h: string): [number, number, number] => [1, 3, 5].map((o) => parseInt(h.slice(o, o + 2), 16) / 255) as [number, number, number];

// --- background: navy gradient with a warm glow behind the product ---
function background(): Float32Array {
  const px = canvas();
  const top = hex("#0B1626");
  const bottom = hex("#1D3452");
  const glow = hex("#6B4A2A");
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const t = y / (H - 1);
      const d = Math.hypot((x - 540) / 520, (y - 1130) / 520);
      const g = clamp(1 - d) ** 2 * 0.55;
      for (let c = 0; c < 3; c++) px[i + c] = mix(mix(top[c]!, bottom[c]!, t), glow[c]!, g);
      px[i + 3] = 1;
    }
  }
  return px;
}

/** Signed distance to a rounded rectangle (centre cx,cy, half-size hw,hh, radius r). */
function sdRoundRect(x: number, y: number, cx: number, cy: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(x - cx) - (hw - r);
  const qy = Math.abs(y - cy) - (hh - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

// --- product: a perfume bottle (glass body, neck, black cap) with anti-aliased alpha ---
function product(): Float32Array {
  const px = canvas();
  const amber = hex("#C8862E");
  const amberDark = hex("#7A4513");
  const cap = hex("#141414");
  const gold = hex("#E2B55A");
  for (let y = 820; y < 1400; y++) {
    for (let x = 340; x < 740; x++) {
      const i = (y * W + x) * 4;
      const body = sdRoundRect(x + 0.5, y + 0.5, 540, 1160, 170, 200, 46);
      const neck = sdRoundRect(x + 0.5, y + 0.5, 540, 942, 46, 26, 6);
      const capD = sdRoundRect(x + 0.5, y + 0.5, 540, 872, 74, 56, 14);
      const layers: Array<[number, [number, number, number]]> = [];
      if (body < 1) {
        const t = clamp((x - 370) / 340);
        const shade = 0.55 + 0.45 * Math.sin(t * Math.PI);
        const hi = clamp(1 - Math.abs(x - 430) / 18) * 0.5;
        const col = [0, 1, 2].map((c) => clamp(mix(amberDark[c]!, amber[c]!, shade) + hi)) as [number, number, number];
        layers.push([clamp(0.5 - body), col]);
      }
      if (neck < 1) layers.push([clamp(0.5 - neck), gold]);
      if (capD < 1) {
        const hi = clamp(1 - Math.abs(x - 500) / 10) * 0.35;
        layers.push([clamp(0.5 - capD), [cap[0] + hi, cap[1] + hi, cap[2] + hi]]);
      }
      let a = 0;
      const rgb = [0, 0, 0];
      for (const [la, col] of layers) {
        for (let c = 0; c < 3; c++) rgb[c] = (col[c]! * la + rgb[c]! * a * (1 - la)) / Math.max(la + a * (1 - la), 1e-6);
        a = la + a * (1 - la);
      }
      px[i] = rgb[0]!;
      px[i + 1] = rgb[1]!;
      px[i + 2] = rgb[2]!;
      px[i + 3] = a;
    }
  }
  return px;
}

// --- shadow: soft elliptical contact shadow under the bottle ---
function shadow(): Float32Array {
  const px = canvas();
  for (let y = 1300; y < 1440; y++) {
    for (let x = 260; x < 820; x++) {
      const i = (y * W + x) * 4;
      const d = Math.hypot((x - 540) / 240, (y - 1362) / 40);
      px[i + 3] = clamp(1 - d) ** 1.6 * 0.6;
    }
  }
  return px;
}

function logoSvg(fill: string, accent: string): string {
  // Shapes only (no <text>), so rendering never depends on installed fonts.
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 96" width="240" height="96">
  <path d="M48 8 L88 48 L48 88 L8 48 Z" fill="${accent}"/>
  <path d="M48 28 L68 48 L48 68 L28 48 Z" fill="${fill}"/>
  <rect x="104" y="22" width="124" height="14" rx="7" fill="${fill}"/>
  <rect x="104" y="44" width="96" height="10" rx="5" fill="${fill}" opacity="0.85"/>
  <rect x="104" y="62" width="112" height="10" rx="5" fill="${fill}" opacity="0.7"/>
</svg>
`;
}

const copy = {
  headline: "عطر العود الملكي",
  subline: "مزيج فاخر من العود الكمبودي والورد الطائفي يدوم معك طوال اليوم",
  offer: "خصم ٣٠٪ لفترة محدودة",
  cta: "اطلب الآن",
};

const brand = {
  name: "بريق",
  version: "2026.12-sample",
  fonts: {
    display: { family: "IBM Plex Sans Arabic", file: "fonts/IBMPlexSansArabic-SemiBold.ttf", weight: 600 },
    body: { family: "IBM Plex Sans Arabic", file: "fonts/IBMPlexSansArabic-Regular.ttf", weight: 400 },
  },
  colors: { ink: "#0F1B2D", paper: "#FFFFFF", gold: "#E8B04B", sand: "#F4EBDD" },
  text: {
    headline: { font: "display", size: 120, minSize: 48, color: ["paper", "ink"] },
    subline: { font: "body", size: 56, minSize: 26, color: ["sand", "ink"] },
    offer: { font: "display", size: 80, minSize: 32, color: ["gold", "ink"] },
    cta: { font: "display", size: 60, minSize: 28, color: ["paper", "ink"] },
  },
  logos: { light: "logos/logo-light.svg", dark: "logos/logo-dark.svg" },
  templates: ["story-product-01"],
};

const layout = {
  template: "story-product-01",
  canvas: { width: W, height: H },
  safeZone: { top: 250, bottom: 250 },
  boxes: {
    logo: { x: 420, y: 280, w: 240, h: 96, align: "center" },
    headline: { x: 90, y: 410, w: 900, h: 200, align: "right", maxLines: 2 },
    subline: { x: 90, y: 630, w: 900, h: 150, align: "right", maxLines: 2 },
    offer: { x: 90, y: 1450, w: 900, h: 110, align: "center", maxLines: 1 },
    cta: { x: 290, y: 1570, w: 500, h: 90, align: "center", maxLines: 1 },
  },
};

fs.mkdirSync(path.join(outDir, "brand-kit/fonts"), { recursive: true });
fs.mkdirSync(path.join(outDir, "brand-kit/logos"), { recursive: true });

for (const f of ["IBMPlexSansArabic-SemiBold.ttf", "IBMPlexSansArabic-Regular.ttf"]) {
  const src = path.join(fontDir, f);
  if (!fs.existsSync(src)) {
    console.error(`missing ${src} — pass --font-dir <folder with IBM Plex Sans Arabic TTFs> (OFL, github.com/IBM/plex)`);
    process.exit(2);
  }
  fs.copyFileSync(src, path.join(outDir, "brand-kit/fonts", f));
}

const bg = background();
const sh = shadow();
const pr = product();
writePng(path.join(outDir, "product.png"), pr);
writePng(path.join(outDir, "shadow.png"), sh);
writePng(path.join(outDir, "composite.png"), over(over(bg, sh), pr));
fs.writeFileSync(path.join(outDir, "copy.json"), JSON.stringify(copy, null, 2) + "\n");
fs.writeFileSync(path.join(outDir, "layout.json"), JSON.stringify(layout, null, 2) + "\n");
fs.writeFileSync(path.join(outDir, "brand-kit/brand.json"), JSON.stringify(brand, null, 2) + "\n");
fs.writeFileSync(path.join(outDir, "brand-kit/logos/logo-light.svg"), logoSvg("#FFFFFF", "#E8B04B"));
fs.writeFileSync(path.join(outDir, "brand-kit/logos/logo-dark.svg"), logoSvg("#0F1B2D", "#B07A1E"));
console.log(`sample input written to ${outDir}`);
