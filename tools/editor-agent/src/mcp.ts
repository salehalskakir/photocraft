/**
 * A thin, typed wrapper around `photocraft-cli mcp` (headless mode) over stdio.
 *
 * Every tool reply is either JSON text or a PNG image; tool errors are thrown with the
 * server's own message so the caller's report says what the engine refused.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(here, "../../..");

/** The CLI to drive: $PHOTOCRAFT_CLI, else the repo's release build. */
export function cliPath(): string {
  return process.env.PHOTOCRAFT_CLI ?? path.join(REPO_ROOT, "target/release/photocraft-cli");
}

export interface McpOptions {
  readRoot?: string;
  writeRoot?: string;
  /** Extra environment for the server process (e.g. HOME for brand fonts). */
  env?: Record<string, string>;
}

export class Photocraft {
  private constructor(private readonly client: Client) {}

  static async connect(opts: McpOptions = {}): Promise<Photocraft> {
    const args = ["mcp"];
    if (opts.readRoot) args.push("--automation-read-root", opts.readRoot);
    if (opts.writeRoot) args.push("--automation-write-root", opts.writeRoot);
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
    Object.assign(env, opts.env ?? {});
    const transport = new StdioClientTransport({ command: cliPath(), args, env, stderr: "pipe" });
    const client = new Client({ name: "photocraft-editor-agent", version: "0.1.0" });
    await client.connect(transport);
    return new Photocraft(client);
  }

  async close(): Promise<void> {
    await this.client.close();
  }

  listTools() {
    return this.client.listTools();
  }

  /** Calls a tool and returns its JSON result (or raw text when it is not JSON). */
  async tool<T = unknown>(name: string, args: Record<string, unknown> = {}): Promise<T> {
    const res = await this.client.callTool({ name, arguments: args });
    const content = (res.content ?? []) as Array<{ type: string; text?: string }>;
    const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n");
    if (res.isError) throw new Error(`${name}: ${text || "tool error"}`);
    try {
      return JSON.parse(text) as T;
    } catch {
      return text as T;
    }
  }

  /** Calls a tool that answers with a PNG and returns its bytes. */
  async image(name: string, args: Record<string, unknown> = {}): Promise<Buffer> {
    const res = await this.client.callTool({ name, arguments: args });
    const content = (res.content ?? []) as Array<{ type: string; data?: string; text?: string }>;
    if (res.isError) throw new Error(`${name}: ${content.map((c) => c.text ?? "").join("\n")}`);
    const img = content.find((c) => c.type === "image");
    if (!img?.data) throw new Error(`${name}: no image in reply`);
    return Buffer.from(img.data, "base64");
  }

  /** Runs one engine command (command_run). */
  run<T = any>(id: string, params: Record<string, unknown> = {}): Promise<T> {
    return this.tool<T>("command_run", { id, params });
  }
}
