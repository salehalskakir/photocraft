/**
 * The "editor" agent, deterministic part: approved inputs → layered, editable design.
 *
 *   npm run build-design -- [--input <dir>] [--output <dir>]
 *
 * Defaults: <repo>/input and <repo>/output. No LLM is involved: every decision (font size,
 * text colour among the brand's candidates, logo variant, layer visibility) follows a fixed
 * rule written down in the report. Choosing the template is left to the agent upstream.
 *
 * Exit codes: 0 all checks passed and files written · 1 a check failed (nothing saved, or the
 * PSD round-trip failed) · 2 bad input or engine error. report.json is written in every case.
 */
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  contrast,
  decodePng,
  luminance,
  LUMINANCE_PIVOT,
  meanLuminance,
  parseHex,
  percentile,
  pixel,
  type Raster,
} from "./color.js";
import { cliPath, Photocraft, REPO_ROOT } from "./mcp.js";

// ---------------------------------------------------------------- contract

const TEXT_ROLES = ["headline", "subline", "offer", "cta"] as const;
type TextRole = (typeof TEXT_ROLES)[number];

/** Layer names (Arabic), bottom → top: the order the design is built in. */
const LAYER_NAMES = {
  background: "الخلفية",
  shadow: "الظل",
  product: "المنتج",
  headline: "العنوان",
  subline: "العنوان الفرعي",
  offer: "العرض",
  cta: "دعوة الإجراء",
  logo: "الشعار",
} as const;

/** WCAG AA for normal text. */
const MIN_CONTRAST = 4.5;
/** Share of glyph pixels allowed below MIN_CONTRAST (anti-aliasing, highlights in a photo). */
const CONTRAST_PERCENTILE = 0.05;
/** A product/shadow layer may change the approved composite on at most this share of its pixels. */
const MAX_COMPOSITE_DEVIATION = 0.005;
/** Font size step while fitting: ×0.94 rounded down (at least 1 pt) until the text fits or reaches minSize. */
const FIT_FACTOR = 0.94;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  align?: "left" | "center" | "right" | "justify";
  valign?: "top" | "middle" | "bottom";
  maxLines?: number;
}

interface Layout {
  template: string;
  canvas: { width: number; height: number };
  safeZone?: { top?: number; bottom?: number; left?: number; right?: number };
  boxes: Record<TextRole | "logo", Box>;
}

interface FontDef {
  family: string;
  file?: string;
  weight?: number;
  style?: string;
}

interface TextStyle {
  font: string;
  size: number;
  minSize?: number;
  /** A palette key, a #hex, or a list of them (the one with the best contrast wins). */
  color: string | string[];
}

interface Brand {
  name?: string;
  version?: string;
  fonts: Record<string, FontDef>;
  colors: Record<string, string>;
  text: Record<TextRole, TextStyle>;
  /** light = a light logo, for dark backgrounds; dark = a dark logo, for light backgrounds. */
  logos: { light: string; dark: string };
  templates?: unknown;
}

type Copy = Record<TextRole, string>;

interface Check {
  id: string;
  title: string;
  passed: boolean;
  details: unknown;
}

class InputError extends Error {}

// ---------------------------------------------------------------- helpers

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function readJson<T>(file: string): T {
  if (!fs.existsSync(file)) throw new InputError(`ملف مفقود: ${file}`);
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch (e) {
    throw new InputError(`JSON غير صالح في ${file}: ${(e as Error).message}`);
  }
}

const sha256 = (file: string) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function filesUnder(dir: string, base = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? filesUnder(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))]))
    .sort();
}

function engineVersion(): Record<string, unknown> {
  const git = (...a: string[]) => {
    try {
      return execFileSync("git", ["-C", REPO_ROOT, ...a], { encoding: "utf8" }).trim();
    } catch {
      return null;
    }
  };
  return { cli: cliPath(), commit: git("rev-parse", "HEAD"), dirtyWorkingTree: (git("status", "--porcelain") ?? "") !== "" };
}

// ---------------------------------------------------------------- validation

function validate(copy: Copy, layout: Layout, brand: Brand, inputDir: string): void {
  const problems: string[] = [];
  for (const role of TEXT_ROLES) {
    if (typeof copy[role] !== "string" || copy[role].trim() === "") problems.push(`copy.json: "${role}" مفقود أو فارغ`);
  }
  const { width, height } = layout.canvas ?? ({} as Layout["canvas"]);
  if (!(width > 0 && height > 0)) problems.push("layout.json: canvas.width/height مطلوبة");
  if (Math.max(width, height) > 2048) problems.push("layout.json: أكبر ضلع يتجاوز 2048 (حد المعاينة في المحرك)");
  for (const key of [...TEXT_ROLES, "logo"] as const) {
    const b = layout.boxes?.[key];
    if (!b || ![b.x, b.y, b.w, b.h].every((v) => typeof v === "number") || b.w <= 0 || b.h <= 0) {
      problems.push(`layout.json: الصندوق "${key}" ناقص (x,y,w,h)`);
      continue;
    }
    if (key !== "logo" && !(Number.isInteger(b.maxLines) && b.maxLines! >= 1)) problems.push(`layout.json: "${key}".maxLines مطلوب (عدد صحيح ≥ 1)`);
  }
  for (const role of TEXT_ROLES) {
    const t = brand.text?.[role];
    if (!t) {
      problems.push(`brand.json: text.${role} مفقود`);
      continue;
    }
    if (!brand.fonts?.[t.font]) problems.push(`brand.json: text.${role}.font = "${t.font}" غير معرّف في fonts`);
    if (!(t.size > 0)) problems.push(`brand.json: text.${role}.size مطلوب`);
    for (const c of [t.color].flat()) {
      try {
        resolveColor(brand, c);
      } catch (e) {
        problems.push(`brand.json: text.${role}.color: ${(e as Error).message}`);
      }
    }
  }
  for (const [key, f] of Object.entries(brand.fonts ?? {})) {
    if (f.file && !fs.existsSync(path.join(inputDir, "brand-kit", f.file))) problems.push(`brand.json: fonts.${key}.file غير موجود: ${f.file}`);
  }
  for (const v of ["light", "dark"] as const) {
    const p = brand.logos?.[v];
    if (!p || !fs.existsSync(path.join(inputDir, "brand-kit", p))) problems.push(`brand.json: logos.${v} غير موجود: ${p}`);
  }
  for (const f of ["composite.png", "product.png"]) {
    if (!fs.existsSync(path.join(inputDir, f))) problems.push(`ملف مفقود: ${f}`);
  }
  if (problems.length) throw new InputError(problems.join("\n"));
}

function resolveColor(brand: Brand, value: string): { name: string; hex: string } {
  const hex = value.startsWith("#") ? value : brand.colors?.[value];
  if (!hex) throw new Error(`اللون "${value}" غير موجود في colors`);
  parseHex(hex);
  return { name: value, hex: hex.toUpperCase() };
}

// ---------------------------------------------------------------- engine steps

interface LayerInfo {
  id: number;
  name: string;
  kind: string;
  visible: boolean;
  bounds: [number, number, number, number] | null; // x, y, w, h (null for groups)
  text?: { text: string; font: string; sizePt: number };
  children?: LayerInfo[];
}

interface TypeInfo {
  text: string;
  bounds: [number, number, number, number]; // x0, y0, x1, y1
  lines: Array<{ start: number; end: number; baseline: number; descent: number; x0: number; x1: number }>;
  shape: { Box?: { width: number; height: number } };
  runs: Array<{ style: { size_pt: number; font_family: string; weight: number } }>;
  paragraphs: Array<{ style: { direction: string; align: string } }>;
}

interface LogoImport {
  layer: number;
  size: [number, number];
  scale: [number, number];
  offset: [number, number];
  bounds: [number, number, number, number] | null; // x, y, w, h
  shapes: number;
  pixels: number;
  warnings: string[];
}

/** Shape layers anywhere under `l` (doc_inspect / `info` layer trees). */
function countShapes(l: { kind: string; children?: unknown[] }): number {
  return (l.kind === "Shape" ? 1 : 0) + ((l.children ?? []) as Array<{ kind: string; children?: unknown[] }>).reduce((n, c) => n + countShapes(c), 0);
}

/** Pixel bounds `[x, y, w, h]` of a layer; for a group, the union of its children's. */
function layerBounds(l: LayerInfo): [number, number, number, number] | null {
  if (l.bounds && l.bounds[2] > 0 && l.bounds[3] > 0) return l.bounds;
  const kids = (l.children ?? []).map(layerBounds).filter((b): b is [number, number, number, number] => !!b);
  if (!kids.length) return null;
  const x0 = Math.min(...kids.map((b) => b[0]));
  const y0 = Math.min(...kids.map((b) => b[1]));
  const x1 = Math.max(...kids.map((b) => b[0] + b[2]));
  const y1 = Math.max(...kids.map((b) => b[1] + b[3]));
  return [x0, y0, x1 - x0, y1 - y0];
}

class Design {
  constructor(
    private readonly pc: Photocraft,
    private readonly canvas: Layout["canvas"],
  ) {}

  async layers(): Promise<LayerInfo[]> {
    return (await this.pc.tool<{ layers: LayerInfo[] }>("doc_inspect")).layers;
  }

  async render(): Promise<Raster> {
    const r = decodePng(await this.pc.image("doc_render_preview", { max_side: 0 }));
    if (r.width !== this.canvas.width || r.height !== this.canvas.height) {
      throw new Error(`المعاينة بمقاس ${r.width}×${r.height} لا يطابق المستند`);
    }
    return r;
  }

  setVisible(layer: number, visible: boolean) {
    return this.pc.run("layer.setProps", { layer, visible });
  }

  /**
   * Brings a full-canvas image in as one layer, at its own position: open it as a second
   * document, copy, paste in place, close. (file.placeEmbedded reads ambient paths and is
   * disabled for automation.)
   */
  async placeImage(relPath: string, name: string): Promise<number> {
    const opened = await this.pc.tool<{ index: number; width: number; height: number }>("doc_open", { path: relPath });
    try {
      if (opened.width !== this.canvas.width || opened.height !== this.canvas.height) {
        throw new InputError(`${relPath} بمقاس ${opened.width}×${opened.height}، والمطلوب ${this.canvas.width}×${this.canvas.height} (طبقة بمقاس اللوحة)`);
      }
      await this.pc.run("select.all");
      await this.pc.run("edit.copy");
    } finally {
      await this.pc.tool("doc_select", { index: 0 });
    }
    const { layer } = await this.pc.run<{ layer: number }>("edit.pasteSpecial.pasteInPlace");
    await this.pc.tool("doc_close", { index: opened.index });
    await this.pc.run("layer.setProps", { layer, name });
    return layer;
  }

  typeInfo(layer: number): Promise<TypeInfo> {
    return this.pc.run<TypeInfo>("type.info", { layer });
  }
}

/** Does the laid-out text sit inside its box, in at most maxLines, with no character left over? */
function fits(info: TypeInfo, box: Box, text: string): { ok: boolean; lines: number; reason?: string } {
  const lines = info.lines;
  const last = lines[lines.length - 1];
  const chars = [...text].length;
  if (!last) return { ok: false, lines: 0, reason: "لا أسطر" };
  if (lines.length > box.maxLines!) return { ok: false, lines: lines.length, reason: `${lines.length} أسطر > ${box.maxLines}` };
  if (last.end < chars) return { ok: false, lines: lines.length, reason: "نص فائض لم يُعرض" };
  if (last.baseline + last.descent > box.h + 0.5) return { ok: false, lines: lines.length, reason: "يتجاوز ارتفاع الصندوق" };
  if (lines.some((l) => l.x0 < -0.5 || l.x1 > box.w + 0.5)) return { ok: false, lines: lines.length, reason: "سطر أعرض من الصندوق" };
  return { ok: true, lines: lines.length };
}

// ---------------------------------------------------------------- main

async function main(): Promise<number> {
  const startedAt = new Date();
  const inputDir = path.resolve(arg("--input") ?? path.join(REPO_ROOT, "input"));
  const outputDir = path.resolve(arg("--output") ?? path.join(REPO_ROOT, "output"));
  fs.mkdirSync(outputDir, { recursive: true });
  const OUT = { pcraft: "design.pcraft", psd: "design.psd", preview: "preview.png", report: "report.json" };
  // A failed run must not leave a previous run's design next to its report.
  for (const f of [OUT.pcraft, OUT.psd, OUT.preview, OUT.report]) fs.rmSync(path.join(outputDir, f), { force: true });

  const checks: Check[] = [];
  const decisions: Record<string, unknown> = {};
  const report: Record<string, unknown> = {
    status: "running",
    startedAt: startedAt.toISOString(),
    engine: engineVersion(),
    rules: {
      minContrast: MIN_CONTRAST,
      contrastMeasuredAt: `أسوأ ${CONTRAST_PERCENTILE * 100}% من بكسلات الحروف مقابل الخلفية تحتها`,
      fitFactor: FIT_FACTOR,
      logoPivotLuminance: Number(LUMINANCE_PIVOT.toFixed(4)),
      maxCompositeDeviation: MAX_COMPOSITE_DEVIATION,
    },
    checks,
    decisions,
  };
  const finish = (status: "passed" | "failed" | "error", code: number, extra: Record<string, unknown> = {}) => {
    Object.assign(report, extra, { status, finishedAt: new Date().toISOString(), durationMs: Date.now() - startedAt.getTime() });
    fs.writeFileSync(path.join(outputDir, OUT.report), JSON.stringify(report, null, 2) + "\n");
    const failed = checks.filter((c) => !c.passed);
    console.log(`${status === "passed" ? "✔" : "✘"} ${status} — ${checks.length - failed.length}/${checks.length} فحص ناجح`);
    for (const c of failed) console.log(`  ✘ ${c.title}: ${JSON.stringify(c.details)}`);
    if (extra.error) console.error(`  ${String(extra.error)}`);
    console.log(`  report: ${path.join(outputDir, OUT.report)}`);
    return code;
  };

  let work: string | undefined;
  let pc: Photocraft | undefined;
  let logoImport: LogoImport | undefined;
  try {
    // ---- inputs
    const copy = readJson<Copy>(path.join(inputDir, "copy.json"));
    const layout = readJson<Layout>(path.join(inputDir, "layout.json"));
    const brand = readJson<Brand>(path.join(inputDir, "brand-kit/brand.json"));
    validate(copy, layout, brand, inputDir);
    const { width: W, height: H } = layout.canvas;
    const safe = { top: 250, bottom: 250, left: 0, right: 0, ...layout.safeZone };
    const hasShadow = fs.existsSync(path.join(inputDir, "shadow.png"));

    report.inputs = {
      dir: inputDir,
      files: Object.fromEntries(
        ["composite.png", "product.png", "shadow.png", "copy.json", "layout.json"].filter((f) => fs.existsSync(path.join(inputDir, f))).map((f) => [f, sha256(path.join(inputDir, f))]),
      ),
      copy,
    };
    report.template = { name: layout.template, canvas: layout.canvas, safeZone: safe, boxes: layout.boxes };
    const kitDir = path.join(inputDir, "brand-kit");
    report.brandKit = { brand, files: Object.fromEntries(filesUnder(kitDir).map((f) => [f, sha256(path.join(kitDir, f))])) };

    // Layout boxes themselves must respect the safe zone before anything is drawn.
    const outside = (x0: number, y0: number, x1: number, y1: number) =>
      y0 < safe.top - 0.5 || y1 > H - safe.bottom + 0.5 || x0 < safe.left - 0.5 || x1 > W - safe.right + 0.5;
    const badBoxes = Object.entries(layout.boxes).filter(([, b]) => outside(b.x, b.y, b.x + b.w, b.y + b.h)).map(([k]) => k);
    if (badBoxes.length) {
      checks.push({ id: "template-safe-zone", title: "صناديق القالب داخل المنطقة الآمنة", passed: false, details: { outside: badBoxes, safeZone: safe } });
      return finish("failed", 1, { error: "القالب نفسه يضع عناصر خارج المنطقة الآمنة — لم يُبنَ التصميم" });
    }

    // ---- workspace: read root with staged images; HOME whose font folder is the brand kit's
    work = fs.mkdtempSync(path.join(os.tmpdir(), "pc-editor-"));
    const readRoot = path.join(work, "in");
    fs.mkdirSync(readRoot);
    for (const f of ["composite.png", "product.png", "shadow.png"]) {
      if (fs.existsSync(path.join(inputDir, f))) fs.copyFileSync(path.join(inputDir, f), path.join(readRoot, f));
    }
    const home = path.join(work, "home");
    const fontDirs = [path.join(home, "Library/Fonts"), path.join(home, ".local/share/fonts")];
    for (const d of fontDirs) fs.mkdirSync(d, { recursive: true });
    for (const f of filesUnder(path.join(kitDir, "fonts")).filter((f) => /\.(ttf|otf|ttc)$/i.test(f))) {
      for (const d of fontDirs) fs.copyFileSync(path.join(kitDir, "fonts", f), path.join(d, path.basename(f)));
    }

    pc = await Photocraft.connect({ readRoot, writeRoot: outputDir, env: { HOME: home } });

    // ---- fonts: every family the brand uses must be installed in this session
    const { families } = await pc.run<{ families: string[] }>("type.fonts");
    const usedFonts = [...new Set(TEXT_ROLES.map((r) => brand.fonts[brand.text[r].font]!.family))];
    const missingFonts = usedFonts.filter((f) => !families.includes(f));
    checks.push({ id: "fonts", title: "خطوط العلامة متاحة للمحرك", passed: missingFonts.length === 0, details: { used: usedFonts, missing: missingFonts } });
    if (missingFonts.length) return finish("failed", 1, { error: `خطوط غير متاحة: ${missingFonts.join("، ")}` });

    // ---- document + image layers
    await pc.tool("doc_new", { width: W, height: H, background: "transparent", name: layout.template });
    const design = new Design(pc, layout.canvas);
    const scratch = (await design.layers())[0]!.id;
    const composite = decodePng(fs.readFileSync(path.join(inputDir, "composite.png")));
    if (composite.width !== W || composite.height !== H) throw new InputError(`composite.png بمقاس ${composite.width}×${composite.height}، والقالب ${W}×${H}`);

    const ids: Partial<Record<keyof typeof LAYER_NAMES, number>> = {};
    ids.background = await design.placeImage("composite.png", LAYER_NAMES.background);
    await pc.run("layer.delete", { layer: scratch });

    // The approved composite already contains the product (and usually its shadow). A
    // separate layer stays visible only if it leaves that approved image unchanged; otherwise
    // it is kept hidden — editable, but not altering what was approved.
    const visibility: Record<string, unknown> = {};
    for (const key of ["shadow", "product"] as const) {
      if (key === "shadow" && !hasShadow) {
        visibility.shadow = { present: false };
        continue;
      }
      const id = await design.placeImage(`${key}.png`, LAYER_NAMES[key]);
      ids[key] = id;
      const info = (await design.layers()).find((l) => l.id === id)!;
      const [bx, by, bw, bh] = layerBounds(info) ?? [0, 0, 0, 0];
      const r = await design.render();
      let changed = 0;
      let total = 0;
      for (let y = by; y < by + bh; y++) {
        for (let x = bx; x < bx + bw; x++) {
          const a = pixel(r, x, y);
          const b = pixel(composite, x, y);
          total++;
          if (Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) > 6) changed++;
        }
      }
      const deviation = total ? changed / total : 0;
      const visible = deviation <= MAX_COMPOSITE_DEVIATION;
      if (!visible) await design.setVisible(id, false);
      visibility[key] = { visible, deviation: Number(deviation.toFixed(5)), rule: "مرئية فقط إن لم تغيّر الصورة المعتمدة" };
    }
    decisions.imageLayers = visibility;

    // What the text sits on: background + visible shadow/product.
    const base = await design.render();

    // ---- text layers
    const colorDecisions: Record<string, unknown> = {};
    const fitDecisions: Record<string, unknown> = {};
    const fitFailures: string[] = [];
    for (const role of TEXT_ROLES) {
      const box = layout.boxes[role];
      const style = brand.text[role];
      const font = brand.fonts[style.font]!;
      const bgLum = meanLuminance(base, box.x, box.y, box.x + box.w, box.y + box.h);
      const candidates = [style.color].flat().map((c) => {
        const { name, hex } = resolveColor(brand, c);
        return { name, hex, contrastWithBoxMean: Number(contrast(luminance(parseHex(hex)), bgLum).toFixed(2)) };
      });
      // Highest contrast with the box's mean background; ties keep the brand's order.
      const color = candidates.reduce((best, c) => (c.contrastWithBoxMean > best.contrastWithBoxMean ? c : best), candidates[0]!);
      colorDecisions[role] = { chosen: color.name, hex: color.hex, boxMeanLuminance: Number(bgLum.toFixed(4)), candidates };

      let size = style.size;
      const minSize = style.minSize ?? Math.min(12, size);
      const align = box.align ?? "right";
      const { layer } = await pc.run<{ layer: number }>("type.create", {
        x: box.x,
        y: box.y,
        text: copy[role],
        box: [box.x, box.y, box.w, box.h],
        name: LAYER_NAMES[role],
        font: font.family,
        size,
        color: color.hex,
        align,
      });
      ids[role] = layer;
      await pc.run("type.setStyle", {
        layer,
        direction: "rtl",
        align,
        ...(font.weight ? { weight: font.weight } : {}),
        ...(font.style ? { fontStyle: font.style } : {}),
      });

      // Autofit: shrink until the text fits in maxLines inside the box, or minSize is reached.
      const steps: Array<{ size: number; lines: number; reason?: string }> = [];
      let info = await design.typeInfo(layer);
      let fit = fits(info, box, copy[role]);
      steps.push({ size, lines: fit.lines, reason: fit.reason });
      while (!fit.ok && size > minSize) {
        size = Math.max(minSize, Math.min(size - 1, Math.floor(size * FIT_FACTOR)));
        await pc.run("type.setStyle", { layer, size });
        info = await design.typeInfo(layer);
        fit = fits(info, box, copy[role]);
        steps.push({ size, lines: fit.lines, reason: fit.reason });
      }
      if (!fit.ok) fitFailures.push(`${role}: ${fit.reason} حتى عند ${minSize}pt`);

      // Vertical placement inside the box (default top).
      if (fit.ok && box.valign && box.valign !== "top") {
        const last = info.lines[info.lines.length - 1]!;
        const used = last.baseline + last.descent;
        const dy = Math.floor(box.valign === "middle" ? (box.h - used) / 2 : box.h - used);
        if (dy > 0) await pc.run("type.edit", { layer, box: [box.x, box.y + dy, box.w, box.h - dy] });
      }
      fitDecisions[role] = { finalSize: size, startSize: style.size, minSize, lines: fit.lines, maxLines: box.maxLines, fits: fit.ok, steps: steps.length };
    }
    decisions.textColors = colorDecisions;
    decisions.textFit = fitDecisions;
    checks.push({
      id: "autofit",
      title: "كل نص داخل صندوقه وبعدد أسطر ≤ maxLines",
      passed: fitFailures.length === 0,
      details: fitFailures.length ? fitFailures : Object.fromEntries(Object.entries(fitDecisions).map(([k, v]) => [k, `${(v as { finalSize: number }).finalSize}pt`])),
    });

    // ---- logo: light or dark by the mean luminance behind its box
    {
      const box = layout.boxes.logo;
      const lum = meanLuminance(base, box.x, box.y, box.x + box.w, box.y + box.h);
      const variant = lum > LUMINANCE_PIVOT ? "dark" : "light";
      // Imported as vector: plain fills/strokes become shape layers inside a group; anything
      // a shape layer cannot express (gradients, masks, filters…) is placed as pixels and named
      // in the engine's warnings.
      const svg = fs.readFileSync(path.join(kitDir, brand.logos[variant]), "utf8");
      const placed = await pc.run<LogoImport>("shape.importSvg", {
        svg,
        rect: [box.x, box.y, box.w, box.h],
        fit: "contain",
        align: box.align === "left" || box.align === "right" ? box.align : "center",
        valign: "middle",
        name: LAYER_NAMES.logo,
      });
      ids.logo = placed.layer;
      logoImport = placed;
      decisions.logo = {
        variant,
        file: brand.logos[variant],
        meanLuminance: Number(lum.toFixed(4)),
        pivot: Number(LUMINANCE_PIVOT.toFixed(4)),
        vector: { shapeLayers: placed.shapes, pixelLayers: placed.pixels, warnings: placed.warnings },
        scale: Number(placed.scale[0].toFixed(4)),
        placed: placed.bounds,
      };
    }

    // ---- checks
    const layers = await design.layers();
    const byId = new Map(layers.map((l) => [l.id, l]));

    // 1. Approved copy is in its layer, character for character, and the layer is still type.
    const fidelity: Record<string, unknown> = {};
    let fidelityOk = true;
    for (const role of TEXT_ROLES) {
      const layer = byId.get(ids[role]!)!;
      const info = await design.typeInfo(layer.id);
      const same = info.text === copy[role];
      const isType = layer.kind === "Type";
      const rtl = info.paragraphs.every((p) => p.style.direction === "Rtl");
      fidelityOk &&= same && isType && rtl;
      let firstDiff: number | null = null;
      if (!same) {
        const a = [...info.text];
        const b = [...copy[role]];
        firstDiff = a.findIndex((ch, i) => ch !== b[i]);
        if (firstDiff < 0) firstDiff = Math.min(a.length, b.length);
      }
      fidelity[role] = { identical: same, kind: layer.kind, direction: rtl ? "rtl" : "غير rtl", ...(same ? {} : { expected: copy[role], actual: info.text, firstDiff }) };
    }
    checks.push({ id: "copy-fidelity", title: "النص المعتمد موجود حرفيًا في طبقته (نصية، rtl)", passed: fidelityOk, details: fidelity });

    // 2. Contrast, measured where the glyphs actually are: render each text layer alone over
    //    the base and compare the glyph pixels' text colour with the background beneath them.
    const contrastDetails: Record<string, unknown> = {};
    let contrastOk = true;
    const overlay = [...TEXT_ROLES.map((r) => ids[r]!), ids.logo!];
    for (const id of overlay) await design.setVisible(id, false);
    for (const role of TEXT_ROLES) {
      const id = ids[role]!;
      await design.setVisible(id, true);
      const r = await design.render();
      await design.setVisible(id, false);
      const textRgb = parseHex((colorDecisions[role] as { hex: string }).hex);
      const textLum = luminance(textRgb);
      const [x0, y0, x1, y1] = (await design.typeInfo(id)).bounds;
      const ratios: number[] = [];
      for (let y = Math.max(0, Math.floor(y0)); y < Math.min(H, Math.ceil(y1)); y++) {
        for (let x = Math.max(0, Math.floor(x0)); x < Math.min(W, Math.ceil(x1)); x++) {
          const under = pixel(base, x, y);
          const now = pixel(r, x, y);
          const full = Math.max(...[0, 1, 2].map((c) => Math.abs(textRgb[c]! - under[c]!)));
          if (full < 8) {
            // Text colour ≈ background here: invisible, counts as a failing glyph pixel if drawn.
            if (now.some((v, c) => v !== under[c])) ratios.push(contrast(textLum, luminance(under)));
            continue;
          }
          const coverage = Math.max(...[0, 1, 2].map((c) => Math.abs(now[c]! - under[c]!))) / full;
          if (coverage >= 0.5) ratios.push(contrast(textLum, luminance(under)));
        }
      }
      const worst = percentile(ratios, CONTRAST_PERCENTILE);
      const ok = ratios.length > 0 && worst >= MIN_CONTRAST;
      contrastOk &&= ok;
      contrastDetails[role] = {
        passed: ok,
        ratio: Number.isFinite(worst) ? Number(worst.toFixed(2)) : null,
        minimum: ratios.length ? Number(Math.min(...ratios).toFixed(2)) : null,
        median: ratios.length ? Number(percentile(ratios, 0.5).toFixed(2)) : null,
        glyphPixels: ratios.length,
      };
    }
    for (const id of overlay) await design.setVisible(id, true);
    checks.push({ id: "contrast", title: `تباين النص مع الخلفية ≥ ${MIN_CONTRAST}:1`, passed: contrastOk, details: contrastDetails });

    // 3. Safe zone: every visible element except the background.
    const zone: Record<string, unknown> = {};
    let zoneOk = true;
    for (const key of ["shadow", "product", ...TEXT_ROLES, "logo"] as const) {
      const id = ids[key];
      if (id === undefined) continue;
      const layer = byId.get(id)!;
      let rect: [number, number, number, number];
      if (layer.kind === "Type") rect = (await design.typeInfo(id)).bounds;
      else {
        const b = layerBounds(layer);
        if (!b) throw new Error(`الطبقة ${layer.name} فارغة`);
        const [x, y, w, h] = b;
        rect = [x, y, x + w, y + h];
      }
      const out = outside(...rect);
      if (layer.visible) zoneOk &&= !out;
      zone[key] = { inside: !out, visible: layer.visible, bounds: rect.map((v) => Math.round(v)) };
    }
    checks.push({ id: "safe-zone", title: `لا عنصر خارج المنطقة الآمنة (أعلى ${safe.top}px / أسفل ${safe.bottom}px)`, passed: zoneOk, details: zone });

    // 4. Texts and logo never touch each other (ink bounds, after autofit). The product may sit
    //    behind them; contrast above already covers what is under each text.
    const inkRects = (["logo", ...TEXT_ROLES] as const).map((k) => ({ key: k, rect: (zone[k] as { bounds: number[] }).bounds }));
    const overlaps: string[] = [];
    for (let i = 0; i < inkRects.length; i++) {
      for (let j = i + 1; j < inkRects.length; j++) {
        const [a, b] = [inkRects[i]!.rect, inkRects[j]!.rect];
        if (a[0]! < b[2]! && b[0]! < a[2]! && a[1]! < b[3]! && b[1]! < a[3]!) overlaps.push(`${LAYER_NAMES[inkRects[i]!.key]} ↔ ${LAYER_NAMES[inkRects[j]!.key]}`);
      }
    }
    checks.push({ id: "no-overlap", title: "النصوص والشعار لا تتداخل", passed: overlaps.length === 0, details: overlaps.length ? overlaps : "لا تداخل" });

    // 5. Layer order and names.
    const order = ["background", "shadow", "product", ...TEXT_ROLES, "logo"].filter((k) => ids[k as keyof typeof ids] !== undefined) as Array<keyof typeof LAYER_NAMES>;
    const expected = order.map((k) => LAYER_NAMES[k]).reverse();
    const actual = layers.map((l) => l.name);
    checks.push({ id: "layer-order", title: "ترتيب الطبقات وأسماؤها", passed: JSON.stringify(expected) === JSON.stringify(actual), details: { expected, actual } });

    report.layers = layers.map((l) => ({ id: l.id, name: l.name, kind: l.kind, visible: l.visible, bounds: l.bounds }));

    if (checks.some((c) => !c.passed)) return finish("failed", 1, { error: "فشلت فحوصات قبل الحفظ — لم يُحفظ أي ملف تصميم" });

    // ---- save
    const saved: Record<string, unknown> = {};
    for (const [tool, file] of [
      ["doc_save", OUT.pcraft],
      ["doc_export", OUT.psd],
      ["doc_export", OUT.preview],
    ] as const) {
      const r = await pc.tool<{ path: string; warnings: string[] }>(tool, { path: file });
      saved[file] = { warnings: r.warnings, sha256: sha256(path.join(outputDir, file)) };
    }
    report.outputs = saved;
    await pc.close();
    pc = undefined;

    // ---- reopen the PSD (and the .pcraft) with the CLI: text layers must still be text
    for (const file of [OUT.psd, OUT.pcraft]) {
      const raw = execFileSync(cliPath(), ["info", path.join(outputDir, file), "--compact"], { encoding: "utf8", env: { ...process.env, HOME: home } });
      const doc = JSON.parse(raw) as { layers: LayerInfo[]; warnings: string[] };
      const perRole = Object.fromEntries(
        TEXT_ROLES.map((role) => {
          const l = doc.layers.find((x) => x.name === LAYER_NAMES[role]);
          return [role, { found: !!l, kind: l?.kind ?? null, textIdentical: l?.text?.text === copy[role], font: l?.text?.font ?? null }];
        }),
      );
      // The logo must come back as the same number of vector shape layers.
      const logo = doc.layers.find((x) => x.name === LAYER_NAMES.logo);
      const logoShapes = logo ? countShapes(logo) : 0;
      const logoOk = !!logo && logoShapes === logoImport!.shapes;
      const ok = Object.values(perRole).every((v) => v.found && v.kind === "Type" && v.textIdentical) && logoOk;
      checks.push({
        id: `reopen-${path.extname(file).slice(1)}`,
        title: `إعادة فتح ${file} عبر CLI: طبقات النص ما زالت نصية وبالنص نفسه، والشعار ما زال متجهًا`,
        passed: ok,
        details: {
          layers: doc.layers.map((l) => `${l.name} (${l.kind})`),
          textLayers: perRole,
          logo: { found: !!logo, kind: logo?.kind ?? null, shapeLayers: logoShapes, expectedShapeLayers: logoImport!.shapes },
          warnings: doc.warnings,
        },
      });
    }

    const allOk = checks.every((c) => c.passed);
    return finish(allOk ? "passed" : "failed", allOk ? 0 : 1, allOk ? {} : { error: "فشل التحقق بعد إعادة الفتح" });
  } catch (e) {
    const err = e as Error;
    return finish("error", 2, { error: err.message, kind: err instanceof InputError ? "input" : "engine" });
  } finally {
    await pc?.close().catch(() => {});
    if (work) fs.rmSync(work, { recursive: true, force: true });
  }
}

process.exitCode = await main();
