import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { Type } from "typebox";
import type { ExtensionAPI, ToolResult } from "./types.ts";
import { registerBoardTools } from "./board.ts";
import { registerEcoTools } from "./eco.ts";

const execFileAsync = promisify(execFile);

const MAC_CANDIDATES = [
  "/Applications/嘉立创EDA(专业版).app/Contents/MacOS/LCEDA-Pro",
  "/Applications/EasyEDA Pro.app/Contents/MacOS/EasyEDA-Pro"
];

async function resolveCli(): Promise<string> {
  if (process.env.LCEDA_BIN) return process.env.LCEDA_BIN;
  for (const cmd of ["lceda-pro", "easyeda-pro"]) {
    try {
      const { stdout } = await execFileAsync("which", [cmd], { timeout: 3000 });
      if (stdout.trim()) return stdout.trim();
    } catch {
      // continue
    }
  }
  for (const path of [
    ...MAC_CANDIDATES,
    "/usr/local/bin/lceda-pro",
    "/opt/apps/lceda-pro/lceda-pro"
  ]) {
    if (existsSync(path)) return path;
  }
  throw new Error("JLCEDA Pro CLI not found. Set LCEDA_BIN or install the desktop client.");
}

async function codeDir(prefix: string): Promise<string> {
  const base =
    process.env.LUBAN_TMP_DIR ??
    (process.platform === "darwin" ? "/tmp/luban-edacode" : join(process.cwd(), "workspace", "tmp"));
  await mkdir(base, { recursive: true });
  return mkdtemp(join(base, prefix));
}

async function runCli(args: string[], timeoutMs = 120_000): Promise<unknown> {
  const cli = await resolveCli();
  const { stdout } = await execFileAsync(cli, args, {
    timeout: timeoutMs,
    maxBuffer: 32 * 1024 * 1024,
    env: process.env
  });
  const text = stdout.trim();
  if (!text) throw new Error(`Empty output from ${args[0]}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON output from ${args[0]}: ${text.slice(0, 500)}`);
  }
  if (
    parsed &&
    typeof parsed === "object" &&
    "ok" in parsed &&
    (parsed as { ok: boolean }).ok === false
  ) {
    const err = (parsed as { error?: { code?: string; message?: string } }).error;
    throw new Error(`${err?.code ?? "EDA_ERROR"}: ${err?.message ?? "command failed"}`);
  }
  return parsed;
}

function ok(value: unknown, extra: Record<string, unknown> = {}): ToolResult {
  return {
    content: [{ type: "text", text: typeof value === "string" ? value : JSON.stringify(value, null, 2) }],
    details: { ok: true, ...extra }
  };
}

export default function lubanExtension(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "eda_detect",
    label: "Detect JLCEDA Pro",
    description:
      "Detect the installed JLCEDA Pro / EasyEDA Pro desktop CLI, its version and edition. Run this before any EDA operation.",
    parameters: Type.Object({}),
    async execute() {
      const cli = await resolveCli();
      const { stdout } = await execFileAsync(cli, ["--help"], { timeout: 20_000 });
      const first = stdout.split("\n")[0] ?? "";
      return ok(
        {
          executable: cli,
          header: first,
          version: (/4\.\d+\.\d+/.exec(first) ?? ["unknown"])[0],
          edition: /JLCEDA|嘉立创/.test(first) ? "mainland" : "international"
        },
        { executable: cli }
      );
    }
  });

  pi.registerTool({
    name: "eda_doctor",
    label: "Probe EDA bridge",
    description: "Probe the local editor bridge and report endpoint/connected/versionMatch.",
    parameters: Type.Object({}),
    async execute() {
      return ok(await runCli(["doctor"], 30_000));
    }
  });

  pi.registerTool({
    name: "eda_mode",
    label: "Read EDA run mode",
    description: "Read the editor run mode (ONLINE / HALF_OFFLINE / OFFLINE).",
    parameters: Type.Object({}),
    async execute() {
      return ok(await runCli(["mode", "query"], 20_000));
    }
  });

  pi.registerTool({
    name: "eda_open",
    label: "Open EDA project",
    description:
      "Open a .eprj3 project or a bare editor and return its session id. Use headless=true in automation.",
    parameters: Type.Object({
      path: Type.Optional(Type.String({ description: "Absolute path to .eprj/.eprj2/.eprj3/.elib" })),
      headless: Type.Optional(Type.Boolean({ default: true }))
    }),
    async execute(_id, params) {
      const args = ["open", "--headless", String(params.headless ?? true)];
      if (typeof params.path === "string" && params.path.length > 0) {
        args.push("--path", params.path);
      }
      return ok(await runCli(args, 120_000));
    }
  });

  pi.registerTool({
    name: "eda_invoke",
    label: "Run editor JavaScript",
    description:
      "Execute an async JavaScript function body inside an editor session. The code runs as the body of an async function; use return/await. Pass large code through this tool, never through the shell.",
    parameters: Type.Object({
      sessionId: Type.String(),
      code: Type.String({ description: "Async function body, e.g. return eda.sys_Environment.getEditorCurrentVersion()" }),
      args: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
      timeoutMs: Type.Optional(Type.Number({ default: 120_000 }))
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const timeoutMs = Number(params.timeoutMs ?? 120_000);
      const code = String(params.code);
      const inline = process.platform === "darwin" && code.length <= 100_000;
      if (inline) {
        const args = ["invoke", "--session", sessionId, "--ext-uuid", "eda", "--code", code];
        if (params.args && typeof params.args === "object") {
          args.push("--args", JSON.stringify(params.args));
        }
        args.push("--timeout", String(timeoutMs));
        return ok(await runCli(args, timeoutMs + 10_000));
      }

      const dir = await codeDir("pi-");
      const file = join(dir, "op.js");
      await writeFile(file, code, "utf8");
      const args = ["invoke", "--session", sessionId, "--ext-uuid", "eda", "--code-file", file];
      if (params.args && typeof params.args === "object") {
        args.push("--args", JSON.stringify(params.args));
      }
      args.push("--timeout", String(timeoutMs));
      try {
        return ok(await runCli(args, timeoutMs + 10_000));
      } finally {
        setTimeout(() => {
          void rm(dir, { recursive: true, force: true }).catch(() => undefined);
        }, 5 * 60_000).unref();
      }
    }
  });

  pi.registerTool({
    name: "eda_doc",
    label: "Query EDA API/format",
    description:
      "Query the installed editor's API or file-format reference. Always prefer this over memorized signatures.",
    parameters: Type.Object({
      kind: Type.Union([Type.Literal("api"), Type.Literal("format")]),
      search: Type.Optional(Type.String()),
      className: Type.Optional(Type.String()),
      methodName: Type.Optional(Type.String())
    }),
    async execute(_id, params) {
      const args = ["doc", String(params.kind)];
      if (params.search) args.push("--search", String(params.search));
      if (params.className) args.push("--class-name", String(params.className));
      if (params.methodName) args.push("--method-name", String(params.methodName));
      return ok(await runCli(args, 30_000));
    }
  });

  pi.registerTool({
    name: "eda_sessions",
    label: "List EDA sessions",
    description: "List editor sessions with origin, project path and title. Never close origin=user sessions.",
    parameters: Type.Object({}),
    async execute() {
      return ok(await runCli(["session", "list"], 20_000));
    }
  });

  pi.registerTool({
    name: "eda_close",
    label: "Close EDA session",
    description: "Close a CLI-created editor session and destroy its window.",
    parameters: Type.Object({ sessionId: Type.String() }),
    async execute(_id, params) {
      return ok(
        await runCli(["session", "close", "--session", String(params.sessionId), "--destroy"], 30_000)
      );
    }
  });

  pi.registerTool({
    name: "eco_plan",
    label: "Plan an engineering change",
    description:
      "Validate a change contract and return a normalized plan. The contract must list locked constraints, allowed changes and verification items.",
    parameters: Type.Object({
      contract: Type.Record(Type.String(), Type.Unknown())
    }),
    async execute(_id, params) {
      const contract = params.contract as Record<string, unknown>;
      if (!contract || typeof contract !== "object") throw new Error("contract must be an object");
      if (!contract.change_id) throw new Error("contract.change_id is required");
      if (!Array.isArray(contract.allowed_changes) || contract.allowed_changes.length === 0) {
        throw new Error("contract.allowed_changes must be a non-empty array");
      }
      return ok(
        {
          changeId: contract.change_id,
          baseProject: contract.base_project,
          locked: contract.locked ?? {},
          allowedChanges: contract.allowed_changes,
          verify: contract.verify ?? {},
          steps: [
            "open-project",
            "snapshot",
            "read-project",
            "extract-constraints",
            "apply-patches",
            "wait-for-persist",
            "export-netlist-bom",
            "wait-for-consistent",
            "run-erc-drc",
            "semantic-diff",
            "datasheet-invariants",
            "human-approval"
          ]
        },
        { phase: "plan" }
      );
    }
  });

  pi.registerTool({
    name: "eco_verify",
    label: "Verify an EDA session",
    description:
      "Run read-only checks: doctor, mode, session list, and an optional editor JavaScript check. Never writes the project.",
    parameters: Type.Object({
      sessionId: Type.Optional(Type.String()),
      checkCode: Type.Optional(Type.String())
    }),
    async execute(_id, params) {
      const results: Record<string, unknown> = {};
      results.doctor = await runCli(["doctor"], 30_000);
      results.mode = await runCli(["mode", "query"], 20_000);
      results.sessions = await runCli(["session", "list"], 20_000);
      if (params.sessionId && params.checkCode) {
        const code = String(params.checkCode);
        if (process.platform === "darwin" && code.length <= 100_000) {
          results.check = await runCli(
            ["invoke", "--session", String(params.sessionId), "--ext-uuid", "eda", "--code", code, "--timeout", "60000"],
            70_000
          );
        } else {
          const dir = await codeDir("verify-");
          const file = join(dir, "check.js");
          await writeFile(file, code, "utf8");
          try {
            results.check = await runCli(
              ["invoke", "--session", String(params.sessionId), "--ext-uuid", "eda", "--code-file", file, "--timeout", "60000"],
              70_000
            );
          } finally {
            setTimeout(() => {
              void rm(dir, { recursive: true, force: true }).catch(() => undefined);
            }, 5 * 60_000).unref();
          }
        }
      }
      return ok(results, { phase: "verify" });
    }
  });

  pi.registerTool({
    name: "eco_report",
    label: "Write an ECO report",
    description: "Render a Markdown ECO report from a contract, patches and verification results.",
    parameters: Type.Object({
      runId: Type.String(),
      contract: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
      patches: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
      verifications: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown())))
    }),
    async execute(_id, params) {
      const contract = (params.contract ?? {}) as Record<string, unknown>;
      const lines: string[] = [];
      lines.push(`# ECO ${String(contract.change_id ?? params.runId)}`);
      lines.push("");
      lines.push(`- Run: ${params.runId}`);
      lines.push(`- Project: ${String(contract.base_project ?? "(unknown)")}`);
      lines.push("");
      lines.push("## Patches");
      const patches = (params.patches ?? []) as Array<Record<string, unknown>>;
      if (patches.length === 0) lines.push("_No patches recorded._");
      for (const p of patches) {
        lines.push(`- \`${p.op}\` ${p.target}: ${p.before ?? "?"} → ${p.after ?? "?"} (${p.reason ?? ""})`);
      }
      lines.push("");
      lines.push("## Verification");
      const verifications = (params.verifications ?? []) as Array<Record<string, unknown>>;
      if (verifications.length === 0) lines.push("_No verification results recorded._");
      for (const v of verifications) {
        lines.push(`- ${v.level ?? "?"} ${v.name ?? ""}: **${v.status ?? "?"}** ${v.detail ?? ""}`);
      }
      return ok(lines.join("\n"), { phase: "report" });
    }
  });

  pi.registerTool({
    name: "luban_self_test",
    label: "Run EDA smoke test",
    description:
      "Open a headless editor, read its runtime version, list sessions, and close the session. Used by `luban self-test`.",
    parameters: Type.Object({}),
    async execute() {
      const opened = (await runCli(["open", "--headless", "true"], 120_000)) as {
        value?: { sessionId?: string };
      };
      const sessionId = opened.value?.sessionId;
      if (!sessionId) throw new Error("open did not return a sessionId");
      try {
        const version = await runCli(
          [
            "invoke",
            "--session",
            sessionId,
            "--code",
            "return {version: eda.sys_Environment.getEditorCurrentVersion(), isClient: eda.sys_Environment.isClient()};",
            "--timeout",
            "60000"
          ],
          70_000
        );
        return ok({ sessionId, version }, { phase: "self-test" });
      } finally {
        await runCli(["session", "close", "--session", sessionId, "--destroy"], 30_000).catch(
          () => undefined
        );
      }
    }
  });

  registerEcoTools(pi);
  registerBoardTools(pi);
}
