import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type Envelope<T = unknown> =
  | { ok: true; value: T; logs?: unknown[]; durationMs?: number }
  | { ok: false; error: { code: string; message: string; [k: string]: unknown } };

export interface EdaOptions {
  executable?: string;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
}

export interface DetectResult {
  executable: string;
  version: string;
  edition: "mainland" | "international";
  onPath: boolean;
}

const MAC_CANDIDATES = [
  "/Applications/嘉立创EDA(专业版).app/Contents/MacOS/LCEDA-Pro",
  "/Applications/EasyEDA Pro.app/Contents/MacOS/EasyEDA-Pro"
];

const LINUX_CANDIDATES = ["/usr/local/bin/lceda-pro", "/opt/apps/lceda-pro/lceda-pro"];

async function which(cmd: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync("which", [cmd], { timeout: 5000 });
    return stdout.trim() || undefined;
  } catch {
    return undefined;
  }
}

export async function resolveExecutable(explicit?: string): Promise<string> {
  if (explicit) return explicit;
  if (process.env.LCEDA_BIN) return process.env.LCEDA_BIN;

  for (const cmd of ["lceda-pro", "easyeda-pro"]) {
    const found = await which(cmd);
    if (found) return found;
  }
  for (const path of [...MAC_CANDIDATES, ...LINUX_CANDIDATES]) {
    if (existsSync(path)) return path;
  }
  throw new Error(
    "No JLCEDA Pro CLI found. Set LCEDA_BIN or install the desktop client 4.1.70+."
  );
}

export class LcedaCli {
  readonly executable: string;
  readonly timeoutMs: number;

  private constructor(executable: string, timeoutMs: number) {
    this.executable = executable;
    this.timeoutMs = timeoutMs;
  }

  static async create(opts: EdaOptions = {}): Promise<LcedaCli> {
    const executable = await resolveExecutable(opts.executable);
    return new LcedaCli(executable, opts.timeoutMs ?? 60_000);
  }

  async raw(args: string[], timeoutMs = this.timeoutMs): Promise<{ stdout: string; stderr: string }> {
    return execFileAsync(this.executable, args, {
      timeout: timeoutMs,
      maxBuffer: 32 * 1024 * 1024,
      env: process.env
    });
  }

  async json<T = unknown>(args: string[], timeoutMs = this.timeoutMs): Promise<Envelope<T>> {
    const { stdout } = await this.raw(args, timeoutMs);
    const text = stdout.trim();
    if (!text) throw new Error(`Empty output from: ${this.executable} ${args.join(" ")}`);
    try {
      return JSON.parse(text) as Envelope<T>;
    } catch {
      throw new Error(`Non-JSON output from ${args[0]}: ${text.slice(0, 500)}`);
    }
  }

  async detect(): Promise<DetectResult> {
    const help = await this.raw(["--help"], 20_000);
    const first = help.stdout.split("\n")[0] ?? "";
    const version = (/4\.\d+\.\d+/.exec(first) ?? ["unknown"])[0];
    const edition = /JLCEDA|嘉立创/.test(first) ? "mainland" : "international";
    const onPath = !this.executable.includes("/");
    return { executable: this.executable, version, edition, onPath };
  }

  async doctor(): Promise<Envelope> {
    return this.json(["doctor"], 30_000);
  }

  async mode(): Promise<Envelope> {
    return this.json(["mode", "query"], 20_000);
  }

  async open(path?: string, headless = true): Promise<Envelope<{ sessionId: string; path: string; headless: boolean }>> {
    const args = ["open", "--headless", String(headless)];
    if (path) args.push("--path", path);
    return this.json(args, 120_000);
  }

  async invoke<T = unknown>(
    sessionId: string,
    code: string,
    args?: Record<string, unknown>,
    timeoutMs = 120_000
  ): Promise<Envelope<T>> {
    // On macOS the app may read --code-file in a detached child after the CLI
    // parent exits. Prefer inline code for normal-size snippets; for large code
    // keep the file around long enough for the editor to read it.
    const inline = process.platform === "darwin" && code.length <= 100_000;
    if (inline) {
      const cliArgs = ["invoke", "--session", sessionId, "--ext-uuid", "eda", "--code", code];
      if (args) cliArgs.push("--args", JSON.stringify(args));
      cliArgs.push("--timeout", String(timeoutMs));
      return this.json<T>(cliArgs, timeoutMs + 10_000);
    }

    const base =
      process.env.LUBAN_TMP_DIR ??
      (process.platform === "darwin" ? "/tmp/luban-edacode" : join(process.cwd(), "workspace", "tmp"));
    await mkdir(base, { recursive: true });
    const dir = await mkdtemp(join(base, "edacode-"));
    const file = join(dir, "op.js");
    await writeFile(file, code, "utf8");
    const cliArgs = ["invoke", "--session", sessionId, "--ext-uuid", "eda", "--code-file", file];
    if (args) cliArgs.push("--args", JSON.stringify(args));
    cliArgs.push("--timeout", String(timeoutMs));
    try {
      return await this.json<T>(cliArgs, timeoutMs + 10_000);
    } finally {
      // Do not unlink before the editor has read it; clean up on a later run.
      setTimeout(() => {
        void rm(dir, { recursive: true, force: true }).catch(() => undefined);
      }, 5 * 60_000).unref();
    }
  }

  async doc(kind: "api" | "format", query: string[] = []): Promise<Envelope> {
    return this.json(["doc", kind, ...query], 30_000);
  }

  async close(sessionId: string): Promise<Envelope> {
    return this.json(["session", "close", "--session", sessionId, "--destroy"], 30_000);
  }

  async sessions(): Promise<Envelope> {
    return this.json(["session", "list"], 20_000);
  }
}

/** 读取当前工程的元信息；调用方必须已在会话中打开工程。 */
export function currentProjectCode(): string {
  return `
const info = await eda.dmt_Project.getCurrentProjectInfo();
return info;
`.trim();
}

/** 导出网表（base64）以便宿主落盘。 */
export function netlistCode(): string {
  return `
const file = await eda.sch_ManufactureData.getNetlistFile();
if (!file) throw new Error('no netlist returned');
const b64 = await new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.readAsDataURL(file);
});
return { name: file.name, base64: b64 };
`.trim();
}

/** 导出 BOM（base64）以便宿主落盘。 */
export function bomCode(): string {
  return `
const file = await eda.sch_ManufactureData.getBomFile();
if (!file) throw new Error('no bom returned');
const b64 = await new Promise((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.readAsDataURL(file);
});
return { name: file.name, base64: b64 };
`.trim();
}
