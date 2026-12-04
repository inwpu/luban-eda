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

test("V3 divider check passes for a 10k/3.24k 5V feedback", () => {
  const result = verifyEco({
    ...baseInput,
    electrical: {
      dividers: [
        { name: "buck 5V", vref: 1.23, rTop: 10_000, rBottom: 3240, expectedVout: 5.0, tolerancePct: 5 }
      ]
    }
  });
  assert.ok(result.checks.some((check) => check.name === "divider: buck 5V" && check.status === "passed"));
});

test("V3 divider check fails for a wrong feedback ratio", () => {
  const result = verifyEco({
    ...baseInput,
    electrical: {
      dividers: [
        { name: "buck 5V", vref: 1.23, rTop: 10_000, rBottom: 4700, expectedVout: 5.0, tolerancePct: 5 }
      ]
    }
  });
  assert.equal(result.passed, false);
  assert.ok(result.checks.some((check) => check.name === "divider: buck 5V" && check.status === "failed"));
});

test("V3 voltage rating fails when the rail exceeds the part rating", () => {
  const result = verifyEco({
    ...baseInput,
    electrical: {
      rails: { VIN_24V: 24 },
      limits: [{ designator: "C10", maxVoltage: 16, net: "VIN_24V" }]
    }
  });
  assert.equal(result.passed, false);
  assert.ok(result.checks.some((check) => check.name === "max voltage: C10" && check.status === "failed"));
});

test("V3 voltage rating passes with headroom", () => {
  const result = verifyEco({
    ...baseInput,
    electrical: {
      rails: { VIN_24V: 24 },
      limits: [{ designator: "C10", maxVoltage: 50, net: "VIN_24V" }]
    }
  });
  assert.ok(result.checks.some((check) => check.name === "max voltage: C10" && check.status === "passed"));
});

test("V3 pull-up check fails when no resistor bridges the net and rail", () => {
  const result = verifyEco({ ...baseInput, electrical: { pullups: [{ net: "I2C_SCL", rail: "3V3" }] } });
  assert.ok(result.checks.some((check) => check.name === "pull-up: I2C_SCL" && check.status === "failed"));
});

test("V3 pull-up check passes when a resistor bridges the net and rail", () => {
  const withPullup = netlist({
    U2: { "42": "I2C_SCL", "43": "I2C_SDA", "16": "FAN_GATE" },
    U4: { "3": "I2C_SCL", "4": "I2C_SDA" },
    R9: { "1": "FAN_GATE", "2": "FAN_GATE" },
    Q1: { "1": "FAN_GATE" },
    R10: { "1": "I2C_SCL", "2": "3V3" }
  });
  const result = verifyEco({
    ...baseInput,
    after: withPullup,
    expectedComponentCount: 5,
    electrical: { pullups: [{ net: "I2C_SCL", rail: "3V3" }] }
  });
  assert.ok(result.checks.some((check) => check.name === "pull-up: I2C_SCL" && check.status === "passed"));
});

test("V3 differential pair passes when both nets exist and are balanced", () => {
  const withPair = netlist({
    U2: { "42": "I2C_SCL", "43": "I2C_SDA" },
    J1: { "1": "PCIE_TX_P", "2": "PCIE_TX_N" },
    J2: { "1": "PCIE_TX_P", "2": "PCIE_TX_N" }
  });
  const result = verifyEco({
    ...baseInput,
    after: withPair,
    expectedComponentCount: 3,
    differentialPairs: [{ name: "PCIE_TX", p: "PCIE_TX_P", n: "PCIE_TX_N" }]
  });
  assert.ok(result.checks.some((check) => check.name === "diff pair: PCIE_TX" && check.status === "passed"));
});

test("V3 differential pair fails when one net is missing", () => {
  const result = verifyEco({
    ...baseInput,
    differentialPairs: [{ name: "PCIE_TX", p: "PCIE_TX_P", n: "PCIE_TX_N" }]
  });
  assert.equal(result.passed, false);
  assert.ok(result.checks.some((check) => check.name === "diff pair: PCIE_TX" && check.status === "failed"));
});

test("V3 differential pair fails when pin counts differ", () => {
  const unbalanced = netlist({
    U2: { "42": "I2C_SCL", "43": "I2C_SDA" },
    J1: { "1": "PCIE_TX_P", "2": "PCIE_TX_P", "3": "PCIE_TX_N" }
  });
  const result = verifyEco({
    ...baseInput,
    after: unbalanced,
    expectedComponentCount: 2,
    differentialPairs: [{ name: "PCIE_TX", p: "PCIE_TX_P", n: "PCIE_TX_N" }]
  });
  assert.equal(result.passed, false);
});

const railNetlist = netlist({ U2: { "1": "5V", "2": "3V3", "3": "1V8" } });
const railInput = {
  before: railNetlist,
  after: railNetlist,
  drc: [],
  expectedComponentCount: 1,
  expectedNets: ["5V", "3V3", "1V8"],
  allowedChangedNets: [],
  lockedComponents: ["U2"]
};

test("V3 power sequence passes for 5V -> 3V3 -> 1V8", () => {
  const result = verifyEco({
    ...railInput,
    powerSequence: {
      rails: ["5V", "3V3", "1V8"],
      order: [
        { rail: "5V", after: null },
        { rail: "3V3", after: "5V" },
        { rail: "1V8", after: "3V3" }
      ],
      expectedOrder: ["5V", "3V3", "1V8"]
    }
  });
  assert.ok(result.checks.some((check) => check.name === "power: 1V8" && check.status === "passed"));
});

test("V3 power sequence fails on order violation", () => {
  const result = verifyEco({
    ...railInput,
    powerSequence: {
      rails: ["5V", "3V3", "1V8"],
      order: [
        { rail: "5V", after: null },
        { rail: "1V8", after: "5V" },
        { rail: "3V3", after: "1V8" }
      ],
      expectedOrder: ["5V", "3V3", "1V8"]
    }
  });
  assert.equal(result.passed, false);
  assert.ok(result.checks.some((check) => check.name === "power: order" && check.status === "failed"));
});
