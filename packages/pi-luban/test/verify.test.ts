import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyEco, type NetlistFile } from "../extensions/verify.ts";

function netlist(
  components: Record<string, Record<string, string>>
): NetlistFile {
  return {
    components: Object.fromEntries(
      Object.entries(components).map(([ref, pins]) => [
        ref,
        {
          props: { Designator: ref },
          pinInfoMap: Object.fromEntries(
            Object.entries(pins).map(([pin, net]) => [pin, { net }])
          )
        }
      ])
    )
  };
}

const before = netlist({
  U2: { "42": "I2C_SCL", "43": "I2C_SDA", "16": "FAN_GATE" }
});

const after = netlist({
  U2: { "42": "I2C_SCL", "43": "I2C_SDA", "16": "FAN_GATE" },
  U4: { "3": "I2C_SCL", "4": "I2C_SDA" },
  R9: { "1": "FAN_GATE", "2": "FAN_GATE" },
  Q1: { "1": "FAN_GATE" }
});

const baseInput = {
  before,
  after,
  drc: [] as Array<{ type?: string }>,
  expectedComponentCount: 4,
  expectedNets: ["I2C_SCL", "I2C_SDA", "FAN_GATE"],
  allowedChangedNets: ["I2C_SCL", "I2C_SDA", "FAN_GATE"],
  lockedComponents: ["U2"],
  expectedNetPins: {
    I2C_SCL: ["U2.42", "U4.3"],
    I2C_SDA: ["U2.43", "U4.4"],
    FAN_GATE: ["Q1.1", "R9.1", "R9.2", "U2.16"]
  }
};

test("passes a valid sensor/output ECO", () => {
  const result = verifyEco(baseInput);
  assert.equal(result.passed, true);
  assert.deepEqual(result.changedNets.sort(), ["FAN_GATE", "I2C_SCL", "I2C_SDA"]);
  assert.equal(result.componentCount, 4);
});

test("fails when SDA/SCL are swapped even though nets are allowed", () => {
  const swapped = netlist({
    U2: { "42": "I2C_SCL", "43": "I2C_SDA", "16": "FAN_GATE" },
    U4: { "3": "I2C_SDA", "4": "I2C_SCL" },
    R9: { "1": "FAN_GATE", "2": "FAN_GATE" },
    Q1: { "1": "FAN_GATE" }
  });
  const result = verifyEco({ ...baseInput, after: swapped });
  assert.equal(result.passed, false);
  assert.equal(result.pinMismatches.length, 2);
  assert.ok(result.checks.some((check) => check.name === "pin-level expectations" && check.status === "failed"));
});

test("fails when a locked component disappears", () => {
  const missing = netlist({
    U4: { "3": "I2C_SCL", "4": "I2C_SDA" },
    R9: { "1": "FAN_GATE", "2": "FAN_GATE" },
    Q1: { "1": "FAN_GATE" }
  });
  const result = verifyEco({ ...baseInput, after: missing });
  assert.equal(result.passed, false);
  assert.deepEqual(result.missingComponents, ["U2"]);
});

test("fails on an unexpected net change", () => {
  const unexpected = netlist({
    U2: { "42": "I2C_SCL", "43": "I2C_SDA", "16": "FAN_GATE" },
    U4: { "3": "WRONG_NET", "4": "I2C_SDA" },
    R9: { "1": "FAN_GATE", "2": "FAN_GATE" },
    Q1: { "1": "FAN_GATE" }
  });
  const result = verifyEco({ ...baseInput, after: unexpected });
  assert.equal(result.passed, false);
  assert.ok(result.unexpectedNets.includes("WRONG_NET"));
});

test("fails on a component-count mismatch", () => {
  const result = verifyEco({ ...baseInput, expectedComponentCount: 5 });
  assert.equal(result.passed, false);
  assert.ok(result.checks.some((check) => check.name === "component count" && check.status === "failed"));
});

test("fails on a DRC error", () => {
  const result = verifyEco({ ...baseInput, drc: [{ type: "error" }] });
  assert.equal(result.passed, false);
  assert.ok(result.checks.some((check) => check.name === "ERC/DRC" && check.status === "failed"));
});
