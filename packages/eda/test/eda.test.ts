import { test } from "node:test";
import assert from "node:assert/strict";
import { LcedaCli, resolveExecutable } from "../src/index.ts";

async function maybeCli(): Promise<LcedaCli | undefined> {
  try {
    await resolveExecutable();
    return await LcedaCli.create({ timeoutMs: 30_000 });
  } catch {
    return undefined;
  }
}

test("detects the installed JLCEDA Pro CLI", async (t) => {
  const cli = await maybeCli();
  if (!cli) {
    t.skip("JLCEDA Pro CLI not installed on this machine");
    return;
  }
  const info = await cli.detect();
  assert.match(info.version, /^4\./);
  assert.ok(["mainland", "international"].includes(info.edition));
});

test("doctor returns a JSON envelope", async (t) => {
  const cli = await maybeCli();
  if (!cli) {
    t.skip("JLCEDA Pro CLI not installed on this machine");
    return;
  }
  const doctor = await cli.doctor();
  assert.equal(typeof doctor.ok, "boolean");
  if (doctor.ok) {
    assert.equal(typeof (doctor.value as { endpoint?: string }).endpoint, "string");
  }
});

test("mode query returns a known mode", async (t) => {
  const cli = await maybeCli();
  if (!cli) {
    t.skip("JLCEDA Pro CLI not installed on this machine");
    return;
  }
  const mode = await cli.mode();
  assert.equal(mode.ok, true);
  if (mode.ok) {
    const value = mode.value as { mode?: string };
    assert.ok(["ONLINE", "OFFLINE", "HALF_OFFLINE"].includes(String(value.mode)));
  }
});
