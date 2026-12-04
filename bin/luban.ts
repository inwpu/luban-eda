#!/usr/bin/env -S npx tsx
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { LcedaCli } from "../packages/eda/src/index.ts";

const execFileAsync = promisify(execFile);
const repoRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const envPath = join(repoRoot, ".env.local");

async function loadEnv(): Promise<void> {
  if (!existsSync(envPath)) return;
  const text = await readFile(envPath, "utf8");
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

function mask(value: string | undefined): string {
  if (!value) return "(missing)";
  return `${value.slice(0, 5)}…${value.slice(-4)}`;
}

async function doctor(): Promise<number> {
  const results: Array<{ name: string; ok: boolean; detail: string }> = [];

  results.push({
    name: "node",
    ok: Number(process.versions.node.split(".")[0]) >= 22,
    detail: process.version
  });

  try {
    const { stdout } = await execFileAsync("pi", ["--version"], { timeout: 10_000 });
    const version = stdout.trim();
    results.push({
      name: "pi",
      ok: version === "1.7.0",
      detail: version === "1.7.0" ? version : `${version} (expected 1.7.0)`
    });
  } catch (error) {
    results.push({ name: "pi", ok: false, detail: String(error) });
  }

  try {
    const cli = await LcedaCli.create({ timeoutMs: 30_000 });
    const info = await cli.detect();
    results.push({
      name: "lceda",
      ok: /^4\./.test(info.version),
      detail: `${info.version} ${info.edition} ${info.executable}`
    });
    const doctorInfo = await cli.doctor();
    results.push({
      name: "lceda-bridge",
      ok: doctorInfo.ok,
      detail: doctorInfo.ok ? JSON.stringify(doctorInfo.value) : JSON.stringify(doctorInfo.error)
    });
  } catch (error) {
    results.push({ name: "lceda", ok: false, detail: String(error) });
  }

  const key = process.env.DEEPSEEK_API_KEY;
  if (!key) {
    results.push({ name: "deepseek-key", ok: false, detail: "(missing)" });
  } else {
    try {
      const response = await fetch("https://api.deepseek.com/models", {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(20_000)
      });
      const body = (await response.json()) as { data?: Array<{ id?: string }> };
      results.push({
        name: "deepseek-key",
        ok: response.ok,
        detail: `${mask(key)} ${response.status} ${(body.data ?? [])
          .map((m) => m.id)
          .filter(Boolean)
          .join(", ")}`
      });
    } catch (error) {
      results.push({ name: "deepseek-key", ok: false, detail: `${mask(key)} ${String(error)}` });
    }
  }

  try {
    const dir = join(repoRoot, "artifacts");
    await mkdir(dir, { recursive: true });
    const probe = join(dir, ".write-probe");
    await writeFile(probe, "ok");
    results.push({ name: "workspace", ok: true, detail: dir });
  } catch (error) {
    results.push({ name: "workspace", ok: false, detail: String(error) });
  }

  for (const r of results) {
    console.log(`${r.ok ? "✓" : "✗"} ${r.name.padEnd(14)} ${r.detail}`);
  }
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  return failed.length === 0 ? 0 : 1;
}

async function selfTest(): Promise<number> {
  const cli = await LcedaCli.create({ timeoutMs: 120_000 });
  const info = await cli.detect();
  console.log(`lceda ${info.version} (${info.edition})`);
  const opened = await cli.open(undefined, true);
  if (!opened.ok) {
    console.error("open failed", opened);
    return 1;
  }
  const sessionId = opened.value.sessionId;
  console.log(`session ${sessionId}`);
  try {
    const result = await cli.invoke<{ version: string; isClient: boolean }>(
      sessionId,
      "return {version: eda.sys_Environment.getEditorCurrentVersion(), isClient: eda.sys_Environment.isClient()};"
    );
    if (!result.ok) {
      console.error("invoke failed", result);
      return 1;
    }
    console.log(`editor ${result.value.version} isClient=${result.value.isClient}`);
    const sessions = await cli.sessions();
    console.log(`sessions ${JSON.stringify(sessions.ok ? sessions.value : sessions.error)}`);
    return 0;
  } finally {
    await cli.close(sessionId).catch(() => undefined);
    console.log("session closed");
  }
}

async function api(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`http://127.0.0.1:${process.env.LUBAN_PORT ?? 4390}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) }
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return response.json();
}

async function run(args: string[]): Promise<number> {
  const caseIndex = args.indexOf("--case");
  const caseId = caseIndex >= 0 ? args[caseIndex + 1] : "case-01";
  const live = args.includes("--live");
  const autoApprove = !args.includes("--no-auto-approve");
  const created = (await api("/api/runs", {
    method: "POST",
    body: JSON.stringify({
      caseId,
      mode: live ? "live" : "mock",
      autoApprove
    })
  })) as { id: string };
  console.log(`run ${created.id} (${live ? "live" : "mock"})`);
  let after = -1;
  for (;;) {
    const events = (await api(`/api/runs/${created.id}/events?after=${after}`)) as Array<{
      seq: number;
      type: string;
      payload: Record<string, unknown>;
    }>;
    for (const event of events) {
      after = event.seq;
      console.log(`#${event.seq} ${event.type} ${JSON.stringify(event.payload).slice(0, 240)}`);
    }
    const current = (await api(`/api/runs/${created.id}`)) as { status: string; result?: string };
    if (["passed", "failed", "aborted"].includes(current.status)) {
      console.log(`finished: ${current.status}`);
      return current.status === "passed" ? 0 : 1;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function main(): Promise<void> {
  await loadEnv();
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "doctor":
      process.exitCode = await doctor();
      return;
    case "self-test":
      process.exitCode = await selfTest();
      return;
    case "run":
      process.exitCode = await run(args);
      return;
    case "ui":
      console.log("Start the server with: npm run dev:server");
      console.log("Then open http://127.0.0.1:4390 (after npm run build:web) or http://127.0.0.1:4311 (vite dev).");
      return;
    case "mcp": {
      const { startMcpServer } = await import("../apps/server/src/mcp.ts");
      await startMcpServer();
      return;
    }
    case "test":
      console.log("Run: npm test");
      return;
    default:
      console.log(`Luban EDA
Usage:
  luban doctor             check node/pi/lceda/deepseek/workspace
  luban self-test          EDA headless open/invoke/close
  luban run --case <id>    run through the local server
  luban run --live         DeepSeek read-only smoke run
  luban ui                 instructions to start the web console
  luban mcp                MCP server on stdio (list/verify/open/export/snapshot/rollback)
  luban test               run unit tests`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
