import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ChangeContractSchema,
  PatchSchema,
  RunEventSchema,
  parseContract
} from "../src/index.ts";

const contract = {
  change_id: "ECO-001",
  base_project: "fixtures/case-01/power_board.eprj3",
  request: {
    type: "rail_upgrade",
    description: "12V -> 24V, keep 5V/3A"
  },
  locked: {
    nets: ["USB_DP", "USB_DM", "VOUT_5V", "GND", "FB"],
    components: ["U2", "L1"]
  },
  constraints: {
    vin_range_v: [18, 36],
    vout_v: 5.0,
    iout_a: 3.0
  },
  allowed_changes: [
    {
      op: "replace_component",
      targets: ["D1"],
      reason: "TVS must cover 24V input"
    }
  ],
  verify: {
    erc: "zero_new_errors",
    locked_unchanged: "strict"
  }
};

test("accepts a valid change contract", () => {
  const parsed = parseContract(contract);
  assert.equal(parsed.change_id, "ECO-001");
  assert.equal(parsed.verify.erc, "zero_new_errors");
  assert.equal(parsed.verify.format, "required");
});

test("rejects a contract without allowed changes", () => {
  const bad = { ...contract, allowed_changes: [] };
  assert.equal(ChangeContractSchema.safeParse(bad).success, false);
});

test("patch requires reason and target", () => {
  const patch = {
    id: "p1",
    op: "update_attribute",
    target: "R1",
    field: "Value",
    before: "10k",
    after: "100k",
    reason: "feedback divider recalculated"
  };
  const parsed = PatchSchema.parse(patch);
  assert.equal(parsed.target, "R1");
  assert.deepEqual(parsed.preconditions, []);
});

test("event requires a sequence number", () => {
  assert.equal(
    RunEventSchema.safeParse({
      seq: 1,
      ts: new Date().toISOString(),
      runId: "r1",
      type: "run_started",
      payload: {}
    }).success,
    true
  );
  assert.equal(
    RunEventSchema.safeParse({
      ts: new Date().toISOString(),
      runId: "r1",
      type: "run_started"
    }).success,
    false
  );
});
