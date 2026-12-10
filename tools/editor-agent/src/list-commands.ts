/**
 * Starts `photocraft-cli mcp`, asks it for its tools (tools/list) and engine commands
 * (command_list), and writes docs/mcp-commands.md grouped by document / layer / text / font /
 * image / shape / export.
 *
 *   npm run commands -- [--out <file>]
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Photocraft, REPO_ROOT } from "./mcp.js";

interface Cmd {
  id: string;
  label: string;
  menu?: string[];
  params?: string;
  shortcut?: string | null;
  enabled?: boolean;
}

const outFile = path.resolve(process.argv[process.argv.indexOf("--out") + 1] && process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1]! : path.join(REPO_ROOT, "docs/mcp-commands.md"));

/**
 * Commands the MCP server refuses because they read or write ambient paths — mirrors
 * authorize_engine_command in crates/automation/src/workspace.rs.
 */
const SAFE_FILE = new Set([
  "file.new",
  "file.newFromClipboard",
  "file.close",
  "file.closeAll",
  "file.closeOthers",
  "file.fileInfo",
  "file.automate.fitImage",
  "file.automate.conditionalModeChange",
  "file.scripts.flattenAllLayerEffects",
  "file.scripts.flattenAllMasks",
  "file.scripts.deleteAllEmptyLayers",
  "file.export.exportPreferences",
]);
const BLOCKED = new Set([
  "pattern.import",
  "pattern.export",
  "edit.presets.migratePresets",
  "measurementLog.export",
  "layer.videoLayers.newVideoLayerFromFile",
  "layer.videoLayers.replaceFootage",
  "layer.videoLayers.reloadFrame",
  "image.applyDataSet",
]);
const PATH_PARAMS = new Map([
  ["image.adjustments.colorLookup", "file"],
  ["layer.newAdjustmentLayer.colorLookup", "file"],
  ["layer.setAdjustment", "file"],
  ["filter.distort.displace", "mapPath"],
  ["layer.quickExportAsPng", "path"],
  ["layer.exportAs", "path"],
]);
function automation(id: string): string {
  if ((id.startsWith("file.") && !SAFE_FILE.has(id)) || BLOCKED.has(id) || (id.startsWith("layer.smartObjects.") && id !== "layer.smartObjects.convertToSmartObject")) {
    return "⛔";
  }
  if (PATH_PARAMS.has(id)) return `⚠️ بلا \`${PATH_PARAMS.get(id)}\``;
  return "✅";
}

const isFont = (c: Cmd) => /font/i.test(c.id) || /font/i.test(c.label);
const GROUPS: Array<{ key: string; title: string; note: string; match: (c: Cmd) => boolean }> = [
  {
    key: "document",
    title: "Document — المستند",
    note: "إنشاء وفتح وإغلاق المستندات وفحصها. أدوات MCP `doc_*` هي الطريق للملفات (الأوامر `file.open/save` مرفوضة في الأتمتة).",
    match: (c) => c.id.startsWith("document.") || (c.id.startsWith("file.") && !c.id.startsWith("file.export.")),
  },
  { key: "layer", title: "Layer — الطبقات", note: "كل أوامر `layer.*`.", match: (c) => c.id.startsWith("layer.") },
  { key: "text", title: "Text — النص", note: "أوامر `type.*` (بدون أوامر الخطوط) و`edit.findAndReplaceText`.", match: (c) => (c.id.startsWith("type.") || c.id === "edit.findAndReplaceText") && !isFont(c) },
  { key: "font", title: "Font — الخطوط", note: "كل أمر يخص الخطوط. الخطوط تُحمَّل من مجلدات خطوط النظام فقط (لا يوجد أمر لتحميل ملف TTF).", match: isFont },
  { key: "image", title: "Image — الصورة", note: "أوامر `image.*` (المقاس، اللوحة، الوضع، التعديلات المباشرة).", match: (c) => c.id.startsWith("image.") },
  { key: "shape", title: "Shape & SVG — الأشكال المتجهة", note: "أوامر `shape.*` — منها `shape.importSvg` الذي يحوّل SVG إلى طبقات أشكال متجهة (يُمرَّر نص الـ SVG نفسه، فيعمل في الأتمتة).", match: (c) => c.id.startsWith("shape.") },
  { key: "export", title: "Export — التصدير", note: "أوامر `file.export.*`. في MCP: `doc_save` / `doc_export` (الامتداد يحدد الصيغة: pcraft, psd, png, jpg, tif, webp…).", match: (c) => c.id.startsWith("file.export.") },
];

const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pc-cmds-"));
const pc = await Photocraft.connect({ readRoot: tmp, writeRoot: tmp });
try {
  const { tools } = await pc.listTools();
  const commands = await pc.tool<Cmd[]>("command_list", {});
  let commit = "";
  try {
    commit = execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    /* not a checkout */
  }

  const out: string[] = [];
  out.push("# أوامر خادم MCP في Photocraft");
  out.push("");
  out.push(`> مولَّد آليًا من \`photocraft-cli mcp\` (وضع headless) عبر \`tools/list\` و\`command_list\` — لا تعدّله يدويًا.`);
  out.push(`> أعد توليده: \`cd tools/editor-agent && npm run commands\`. الإصدار: \`${commit}\` · ${commands.length} أمرًا في السجل · ${tools.length} أداة MCP.`);
  out.push("");
  out.push("**عمود «MCP»:** ✅ يعمل · ⛔ مرفوض في الأتمتة لأنه يقرأ/يكتب مسارات خارج الجذور المصرّح بها");
  out.push("(`crates/automation/src/workspace.rs`) · ⚠️ يعمل بدون معامل المسار المذكور.");
  out.push("");
  out.push("**كيف يُنفَّذ أمر:** `command_run {id, params}` أو عدة أوامر في `command_batch {steps:[{id, params}]}`.");
  out.push("");
  out.push("## المحتويات");
  out.push("");
  out.push("- [أدوات MCP](#أدوات-mcp)");
  for (const g of GROUPS) out.push(`- [${g.title}](#${g.key})`);
  out.push("");

  out.push("## أدوات MCP");
  out.push("");
  out.push("| الأداة | المعاملات | الوصف |");
  out.push("|---|---|---|");
  for (const t of [...tools].sort((a, b) => a.name.localeCompare(b.name))) {
    const props = Object.keys((t.inputSchema?.properties as Record<string, unknown>) ?? {});
    out.push(`| \`${t.name}\` | ${props.map((p) => `\`${p}\``).join(", ") || "—"} | ${esc(t.description ?? "")} |`);
  }
  out.push("");

  for (const g of GROUPS) {
    const list = commands.filter(g.match).sort((a, b) => a.id.localeCompare(b.id));
    out.push(`<a id="${g.key}"></a>`);
    out.push(`## ${g.title} (${list.length})`);
    out.push("");
    out.push(g.note);
    out.push("");
    out.push("| الأمر | الاسم | القائمة | المعاملات | MCP |");
    out.push("|---|---|---|---|---|");
    for (const c of list) {
      out.push(`| \`${c.id}\` | ${esc(c.label)} | ${esc((c.menu ?? []).join(" › ")) || "—"} | ${c.params ? `\`${esc(c.params)}\`` : "—"} | ${automation(c.id)} |`);
    }
    out.push("");
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, out.join("\n"));
  console.log(`wrote ${outFile}: ${tools.length} tools, ${GROUPS.map((g) => `${g.key} ${commands.filter(g.match).length}`).join(", ")}`);
} finally {
  await pc.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
