import { test } from "node:test";
import assert from "node:assert/strict";
import { Store } from "../src/store.ts";

function record(overrides: Partial<Parameters<Store["addKnowledge"]>[0]> = {}) {
  return {
    id: `k-${Math.random().toString(36).slice(2)}`,
    runId: "run-1",
    caseId: "case-sensor-node",
    op: "add_component",
    target: "U4",
    before: "",
    after: "AHT20",
    net: "",
    verified: true,
    createdAt: new Date().toISOString(),
    ...overrides
  };
}

test("indexes and retrieves verified patches by op and target", () => {
  const store = new Store(":memory:");
  try {
    store.addKnowledge(record({ id: "k1", target: "U4" }));
    store.addKnowledge(record({ id: "k2", op: "connect_net", target: "I2C_SCL", net: "I2C_SCL" }));
    assert.equal(store.listKnowledge({ op: "add_component" }).length, 1);
    assert.equal(store.listKnowledge({ target: "U4" })[0].after, "AHT20");
    assert.equal(store.listKnowledge({ net: "I2C_SCL" }).length, 1);
    assert.equal(store.listKnowledge({ caseId: "case-sensor-node" }).length, 2);
  } finally {
    store.close();
  }
});

test("never returns unverified patches", () => {
  const store = new Store(":memory:");
  try {
    store.addKnowledge(record({ id: "bad", verified: false }));
    assert.deepEqual(store.listKnowledge({}), []);
  } finally {
    store.close();
  }
});

test("deduplicates the same patch inside one run", () => {
  const store = new Store(":memory:");
  try {
    store.addKnowledge(record({ id: "a" }));
    store.addKnowledge(record({ id: "b" }));
    assert.equal(store.listKnowledge({}).length, 1);
  } finally {
    store.close();
  }
});

test("caps the result limit", () => {
  const store = new Store(":memory:");
  try {
    for (let index = 0; index < 5; index++) {
      store.addKnowledge(record({ id: `k${index}`, target: `R${index}` }));
    }
    assert.equal(store.listKnowledge({ limit: 2 }).length, 2);
  } finally {
    store.close();
  }
});
