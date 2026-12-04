#!/usr/bin/env -S npx tsx
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { ChangeContractSchema } from "@luban/contracts";
import { LcedaCli } from "../packages/eda/src/index.ts";
import { Store } from "../apps/server/src/store.ts";
import { config } from "../apps/server/src/config.ts";
import { verifyEco, type ElectricalSpec, type NetlistFile } from "../packages/pi-luban/extensions/verify.ts";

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


function argOf(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

function fixtureDir(caseId: string): string {
  return join(repoRoot, "fixtures", caseId);
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, "utf8")) as T;
}

function countNetlist(netlist: NetlistFile): { components: number; nets: number } {
  const components = Object.keys(netlist.components ?? {}).length;
  const nets = new Set<string>();
  for (const component of Object.values(netlist.components ?? {})) {
    for (const pin of Object.values(component.pinInfoMap ?? {})) {
      if (pin.net) nets.add(pin.net);
    }
  }
  return { components, nets: nets.size };
}

async function initCase(args: string[]): Promise<number> {
  const caseId = argOf(args, "--case");
  if (!caseId) {
    console.error("usage: luban init --case <id> [--dest <dir>]");
    return 2;
  }
  const source = fixtureDir(caseId);
  if (!existsSync(source)) {
    console.error(`fixture not found: ${source}`);
    return 1;
  }
  const dest = argOf(args, "--dest") ?? join(repoRoot, "workspace", "cases", caseId);
  await mkdir(dirname(dest), { recursive: true });
  await cp(source, dest, { recursive: true });
  console.log(`initialized ${caseId} -> ${dest}`);
  return 0;
}

async function validateCase(args: string[]): Promise<number> {
  const caseId = argOf(args, "--case");
  if (!caseId) {
    console.error("usage: luban validate --case <id>");
    return 2;
  }
  const dir = fixtureDir(caseId);
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  const contractPath = join(dir, "contract.json");
  let contract: unknown = undefined;
  try {
    contract = await readJson(contractPath);
    const parsed = ChangeContractSchema.safeParse(contract);
    add("contract", parsed.success, parsed.success ? "schema ok" : JSON.stringify(parsed.error.issues).slice(0, 200));
  } catch (error) {
    add("contract", false, String(error));
  }

  let netlist: NetlistFile | undefined;
  try {
    netlist = await readJson<NetlistFile>(join(dir, "netlist.json"));
    const counts = countNetlist(netlist);
    add("netlist", counts.components > 0 && counts.nets > 0, `${counts.components} components / ${counts.nets} nets`);
    const summary = await readJson<{ componentCount?: number; netCount?: number }>(join(dir, "summary.json")).catch(() => undefined);
    const summaryOk = !summary || (summary.componentCount === counts.components && summary.netCount === counts.nets);
    add("summary", summaryOk, summary ? `${summary.componentCount}/${summary.netCount} vs netlist ${counts.components}/${counts.nets}` : "summary.json missing (allowed)");
  } catch (error) {
    add("netlist", false, String(error));
  }

  add("drc", existsSync(join(dir, "drc.json")), existsSync(join(dir, "drc.json")) ? "drc.json present" : "drc.json missing");
  add("preview", existsSync(join(dir, "preview.png")), existsSync(join(dir, "preview.png")) ? "preview.png present" : "preview.png missing");

  for (const check of checks) console.log(`${check.ok ? "✓" : "✗"} ${check.name.padEnd(10)} ${check.detail}`);
  const failed = checks.filter((check) => !check.ok);
  console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
  return failed.length === 0 ? 0 : 1;
}

async function planCase(args: string[]): Promise<number> {
  const caseId = argOf(args, "--case");
  if (!caseId) {
    console.error("usage: luban plan --case <id> [--json]");
    return 2;
  }
  try {
    const contract = ChangeContractSchema.parse(await readJson(join(fixtureDir(caseId), "contract.json")));
    const plan = {
      caseId,
      changeId: (contract as { change_id?: string }).change_id,
      request: contract.request,
      locked: contract.locked,
      allowedChanges: contract.allowed_changes,
      verify: contract.verify,
      plannedPatches: contract.allowed_changes.reduce((sum, change) => sum + Math.max(1, change.targets?.length ?? 0), 0),
      dryRun: true
    };
    if (args.includes("--json")) {
      console.log(JSON.stringify(plan, null, 2));
    } else {
      console.log(`case        ${caseId}`);
      console.log(`change      ${plan.changeId ?? "(none)"}`);
      console.log(`request     ${contract.request.type}: ${contract.request.description}`);
      console.log(`locked      nets=${contract.locked.nets.length} components=${contract.locked.components.length}`);
      for (const change of contract.allowed_changes) {
        console.log(`allowed     ${change.op} targets=${change.targets?.join(",") || "(any)"} reason=${change.reason}`);
      }
      console.log(`patches     ${plan.plannedPatches} (dry-run, no project writes)`);
    }
    return 0;
  } catch (error) {
    console.error(String(error));
    return 1;
  }
}

async function verifyCase(args: string[]): Promise<number> {
  const caseId = argOf(args, "--case");
  const beforePath = argOf(args, "--before");
  const afterPath = argOf(args, "--after") ?? (caseId ? join(fixtureDir(caseId), "netlist.json") : undefined);
  if (!beforePath || !afterPath) {
    console.error("usage: luban verify --before <netlist.json> [--after <netlist.json>] [--case <id>] [--allowed a,b] [--expected-count n]");
    return 2;
  }
  try {
    const before = await readJson<NetlistFile>(beforePath);
    const after = await readJson<NetlistFile>(afterPath);
    const contract = caseId
      ? ChangeContractSchema.parse(await readJson(join(fixtureDir(caseId), "contract.json")))
      : undefined;
    const afterCounts = countNetlist(after);
    const allowed = argOf(args, "--allowed");
    const electricalPath = argOf(args, "--electrical");
    const electrical = electricalPath
      ? await readJson<ElectricalSpec>(electricalPath)
      : undefined;
    const result = verifyEco({
      before,
      after,
      drc: [],
      expectedComponentCount: Number(argOf(args, "--expected-count") ?? afterCounts.components),
      expectedNets: contract?.locked.nets ?? [],
      allowedChangedNets: allowed ? allowed.split(",").map((item) => item.trim()).filter(Boolean) : [],
      lockedComponents: contract?.locked.components ?? [],
      expectedNetPins: undefined,
      electrical
    });
    console.log(JSON.stringify(result, null, 2));
    return result.passed ? 0 : 1;
  } catch (error) {
    console.error(String(error));
    return 1;
  }
}

async function reportCase(args: string[]): Promise<number> {
  const caseId = argOf(args, "--case");
  const runId = argOf(args, "--run");
  if (!caseId && !runId) {
    console.error("usage: luban report --case <id> | --run <runId> [--out <file>]");
    return 2;
  }
  const store = new Store(join(config.dataDir, "luban.sqlite"));
  try {
    const run = runId
      ? store.getRun(runId)
      : store.listRuns(200).find((item) => item.caseId === caseId);
    if (!run) {
      console.error("run not found");
      return 1;
    }
    const events = store.getEvents(run.id);
    const artifacts = store.listArtifacts(run.id);
    const verification = events.filter((event) => event.type === "verification_result");
    const patches = events.filter((event) => event.type === "patch_applied");
    const errors = events.filter((event) => event.type === "error");
    const lines = [
      `# ECO Report — ${run.caseId}`,
      "",
      `- run: ${run.id}`,
      `- mode: ${run.mode}`,
      `- model: ${run.model}`,
      `- status: ${run.status}${run.result ? ` (${run.result})` : ""}`,
      `- started: ${run.startedAt}`,
      `- finished: ${run.finishedAt ?? "-"}`,
      "",
      "## Verification",
      ""
    ];
    if (verification.length === 0) lines.push("(no verification events)");
    for (const event of verification) {
      const payload = event.payload as Record<string, unknown>;
      lines.push(`- ${payload.level ?? ""} ${payload.name ?? ""}: ${payload.status ?? ""} — ${payload.detail ?? ""}`);
    }
    lines.push("", "## Changes", "");
    if (patches.length === 0) lines.push("(no patch events)");
    for (const event of patches) {
      const patch = (event.payload as { patch?: Record<string, unknown> }).patch ?? {};
      lines.push(`- ${patch.op ?? "?"} ${patch.target ?? ""} — ${patch.reason ?? ""}`);
    }
    lines.push("", "## Artifacts", "");
    if (artifacts.length === 0) lines.push("(no stored artifacts)");
    for (const artifact of artifacts) {
      lines.push(`- ${artifact.name}: ${artifact.path} sha256=${artifact.sha256.slice(0, 16)}…`);
    }
    if (errors.length) {
      lines.push("", "## Errors", "");
      for (const event of errors) lines.push(`- ${String((event.payload as { message?: string }).message ?? "")}`);
    }
    const out = argOf(args, "--out") ?? join(repoRoot, "artifacts", run.id, "REPORT.md");
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, lines.join("\n") + "\n");
    console.log(`report written: ${out}`);
    return 0;
  } finally {
    store.close();
  }
}

async function testCases(args: string[]): Promise<number> {
  if (!args.includes("--mock")) {
    const { stdout } = await execFileAsync("npm", ["test"], { cwd: repoRoot, timeout: 180_000 });
    console.log(stdout.trim());
    return 0;
  }
  const cases = (argOf(args, "--cases") ?? "case-self-built,case-sensor-node,case-mcu-substitution")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  let failed = 0;
  for (const caseId of cases) {
    try {
      const created = (await api("/api/runs", {
        method: "POST",
        body: JSON.stringify({ caseId, mode: "mock", autoApprove: true })
      })) as { id: string };
      let status = "queued";
      for (let index = 0; index < 120; index++) {
        const current = (await api(`/api/runs/${created.id}`)) as { status: string };
        status = current.status;
        if (["passed", "failed", "aborted"].includes(status)) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
      }
      console.log(`${status === "passed" ? "✓" : "✗"} ${caseId.padEnd(24)} ${status}`);
      if (status !== "passed") failed++;
    } catch (error) {
      console.log(`✗ ${caseId.padEnd(24)} ${String(error)}`);
      failed++;
    }
  }
  return failed === 0 ? 0 : 1;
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
      process.exitCode = await testCases(args);
      return;
    case "init":
      process.exitCode = await initCase(args);
      return;
    case "validate":
      process.exitCode = await validateCase(args);
      return;
    case "plan":
      process.exitCode = await planCase(args);
      return;
    case "verify":
      process.exitCode = await verifyCase(args);
      return;
    case "report":
      process.exitCode = await reportCase(args);
      return;
    case "bench": {
      const { runBenchmark } = await import("../packages/benchmark/src/index.ts");
      const live = args.includes("--live");
      const caseIds = (argOf(args, "--cases") ?? "case-self-built,case-sensor-node,case-mcu-substitution")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      const outDir = argOf(args, "--out") ?? join(repoRoot, "artifacts", "benchmark");
      const report = await runBenchmark({
        cases: caseIds.map((id) => ({ id, mode: live ? "live" : "mock" })),
        outDir
      });
      for (const result of report.results) {
        console.log(`${result.matched ? "✓" : "✗"} ${result.caseId.padEnd(24)} ${result.status.padEnd(8)} ${result.durationMs}ms ${result.mismatch.join("; ")}`);
      }
      console.log(`
${report.passed}/${report.results.length} matched -> ${outDir}/result.json + report.xml`);
      process.exitCode = report.failed === 0 ? 0 : 1;
      return;
    }
    default:
      console.log(`Luban EDA
Usage:
  luban doctor             check node/pi/lceda/deepseek/workspace
  luban self-test          EDA headless open/invoke/close
  luban init --case <id>   copy a fixture into workspace/cases
  luban validate --case <id>  check contract/netlist/summary/drc consistency
  luban plan --case <id>   dry-run: show contract, locks and allowed changes
  luban verify --before <netlist> [--after <netlist>] [--case <id>]
  luban report --case <id> | --run <runId>  write ECO report from the event store
  luban bench [--live] [--cases a,b]  run the benchmark (mock by default) -> result.json + JUnit
  luban run --case <id>    run through the local server
  luban run --live         DeepSeek read-only smoke run
  luban test [--mock]      unit tests, or mock main cases through the server
  luban ui                 instructions to start the web console
  luban mcp                MCP server on stdio (list/verify/open/export/snapshot/rollback)`);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
