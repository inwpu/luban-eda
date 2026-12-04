import { test } from "node:test";
import assert from "node:assert/strict";
import { toJUnit, type BenchReport } from "../src/index.ts";

const report: BenchReport = {
  generatedAt: "2026-12-04T00:00:00.000Z",
  baseUrl: "http://127.0.0.1:4390",
  passed: 1,
  failed: 1,
  results: [
    {
      caseId: "case-a",
      runId: "run-1",
      mode: "mock",
      status: "passed",
      durationMs: 1200,
      verification: [{ level: "V2", name: "netlist diff", status: "passed" }],
      artifacts: [],
      matched: true,
      mismatch: []
    },
    {
      caseId: "case-b",
      runId: "run-2",
      mode: "mock",
      status: "failed",
      durationMs: 900,
      verification: [],
      artifacts: [],
      matched: false,
      mismatch: ["missing passed V3"]
    }
  ]
};

test("JUnit reports totals and failure messages", () => {
  const xml = toJUnit(report);
  assert.match(xml, /tests="2"/);
  assert.match(xml, /failures="1"/);
  assert.match(xml, /name="case-a" time="1.20"/);
  assert.match(xml, /<failure message="missing passed V3">/);
});
