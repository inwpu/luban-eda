/**
 * Execution-driven benchmark runner.
 *
 * Starts runs through the local Luban server, waits for them to settle, then
 * compares each run with tests/expected/<case>.json and writes result.json +
 * JUnit XML. No text similarity: pass/fail comes from the real run status and
 * its verification events.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface BenchCaseSpec {
  id: string;
  mode?: "mock" | "live";
  task?: string;
}

export interface BenchOptions {
  baseUrl?: string;
  cases: BenchCaseSpec[];
  expectedDir?: string;
  outDir: string;
  timeoutMs?: number;
}

export interface ExpectedCase {
  passed: boolean;
  verificationLevels?: string[];
  allowNoVerification?: boolean;
}

export interface BenchCaseResult {
  caseId: string;
  runId: string;
  mode: string;
  status: string;
  durationMs: number;
  verification: Array<{ level: string; name: string; status: string }>;
  artifacts: Array<{ name: string; sha256: string }>;
  expected?: ExpectedCase;
  matched: boolean;
  mismatch: string[];
}

export interface BenchReport {
  generatedAt: string;
  baseUrl: string;
  passed: number;
  failed: number;
  results: BenchCaseResult[];
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function api<T>(baseUrl: string, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) }
  });
  if (!response.ok) throw new Error(`${path} ${response.status} ${await response.text()}`);
  return response.json() as Promise<T>;
}

export async function runBenchmark(options: BenchOptions): Promise<BenchReport> {
  const baseUrl = (options.baseUrl ?? process.env.LUBAN_SERVER_URL ?? "http://127.0.0.1:4390").replace(/\/$/, "");
  const expectedDir = options.expectedDir ?? "tests/expected";
  const timeoutMs = options.timeoutMs ?? 20 * 60_000;
  const results: BenchCaseResult[] = [];

  for (const spec of options.cases) {
    const startedAt = Date.now();
    const created = await api<{ id: string }>(baseUrl, "/api/runs", {
      method: "POST",
      body: JSON.stringify({ caseId: spec.id, mode: spec.mode ?? "mock", task: spec.task })
    });
    let status = "queued";
    while (Date.now() - startedAt < timeoutMs) {
      const run = await api<{ status: string }>(baseUrl, `/api/runs/${created.id}`);
      status = run.status;
      if (["passed", "failed", "aborted"].includes(status)) break;
      await sleep(1000);
    }
    const events = await api<Array<{ type: string; payload: Record<string, unknown> }>>(
      baseUrl,
      `/api/runs/${created.id}/events`
    );
    const artifacts = await api<Array<{ name: string; sha256: string }>>(
      baseUrl,
      `/api/runs/${created.id}/artifacts`
    );
    const verification = events
      .filter((event) => event.type === "verification_result")
      .map((event) => ({
        level: String(event.payload.level ?? ""),
        name: String(event.payload.name ?? ""),
        status: String(event.payload.status ?? "")
      }));

    let expected: ExpectedCase | undefined;
    try {
      expected = JSON.parse(await readFile(join(expectedDir, `${spec.id}.json`), "utf8")) as ExpectedCase;
    } catch {
      expected = undefined;
    }

    const mismatch: string[] = [];
    if (expected) {
      if (status !== (expected.passed ? "passed" : "failed")) {
        mismatch.push(`status ${status} (expected ${expected.passed ? "passed" : "failed"})`);
      }
      if (expected.verificationLevels && expected.verificationLevels.length > 0) {
        const present = new Set(
          verification.filter((item) => item.status === "passed").map((item) => item.level)
        );
        for (const level of expected.verificationLevels) {
          if (!present.has(level)) mismatch.push(`missing passed ${level}`);
        }
      }
      if (!expected.allowNoVerification && verification.length === 0) {
        mismatch.push("no verification events");
      }
    }

    results.push({
      caseId: spec.id,
      runId: created.id,
      mode: spec.mode ?? "mock",
      status,
      durationMs: Date.now() - startedAt,
      verification,
      artifacts: artifacts.map((item) => ({ name: item.name, sha256: item.sha256 })),
      expected,
      matched: mismatch.length === 0,
      mismatch
    });
  }

  const report: BenchReport = {
    generatedAt: new Date().toISOString(),
    baseUrl,
    passed: results.filter((result) => result.matched).length,
    failed: results.filter((result) => !result.matched).length,
    results
  };
  await mkdir(options.outDir, { recursive: true });
  await writeFile(join(options.outDir, "result.json"), JSON.stringify(report, null, 2));
  await writeFile(join(options.outDir, "report.xml"), toJUnit(report));
  return report;
}

export function toJUnit(report: BenchReport): string {
  const escape = (value: string) =>
    value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const cases = report.results
    .map((result) => {
      const time = (result.durationMs / 1000).toFixed(2);
      if (result.matched) {
        return `    <testcase classname="luban.${escape(result.mode)}" name="${escape(result.caseId)}" time="${time}"/>`;
      }
      return [
        `    <testcase classname="luban.${escape(result.mode)}" name="${escape(result.caseId)}" time="${time}">`,
        `      <failure message="${escape(result.mismatch.join("; ") || result.status)}">run ${escape(result.runId)} status ${escape(result.status)}</failure>`,
        "    </testcase>"
      ].join("\n");
    })
    .join("\n");
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<testsuite name="luban-benchmark" tests="${report.results.length}" failures="${report.failed}" timestamp="${report.generatedAt}">`,
    cases,
    "</testsuite>",
    ""
  ].join("\n");
}
