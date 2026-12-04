import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  compareTree,
  projectDirOf,
  restoreSnapshot
} from "../src/rollback.ts";

async function makeProject(): Promise<{ root: string; projectPath: string; snapshotPath: string }> {
  const root = await mkdtemp(join(tmpdir(), "luban-rollback-"));
  const projectDir = join(root, "project");
  await mkdir(join(projectDir, "sch"), { recursive: true });
  await writeFile(join(projectDir, "board.eprj3"), '{"version":"base"}');
  await writeFile(join(projectDir, "sch", "P1.esch2"), '{"components":25}');

  const snapshotPath = join(root, "snapshot");
  await mkdir(snapshotPath, { recursive: true });
  await writeFile(join(snapshotPath, "board.eprj3"), '{"version":"base"}');
  await mkdir(join(snapshotPath, "sch"), { recursive: true });
  await writeFile(join(snapshotPath, "sch", "P1.esch2"), '{"components":25}');

  return {
    root,
    projectPath: join(projectDir, "board.eprj3"),
    snapshotPath
  };
}

test("restores a project modified mid-run and proves the tree is clean", async () => {
  const { root, projectPath, snapshotPath } = await makeProject();
  try {
    // Simulate an interrupted ECO: a component was written, a temp file left.
    await writeFile(
      join(projectDirOf(projectPath), "sch", "P1.esch2"),
      '{"components":32}'
    );
    await writeFile(join(projectDirOf(projectPath), "sch", "P1.tmp"), "partial");

    const result = await restoreSnapshot({ projectPath, snapshotPath });
    assert.equal(result.clean, true);
    assert.deepEqual(result.mismatched, []);
    assert.deepEqual(result.extra, []);
    assert.equal(
      await readFile(join(projectDirOf(projectPath), "sch", "P1.esch2"), "utf8"),
      '{"components":25}'
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("compareTree reports files that differ from the snapshot", async () => {
  const { root, projectPath, snapshotPath } = await makeProject();
  try {
    await writeFile(join(projectDirOf(projectPath), "board.eprj3"), '{"version":"edited"}');
    const checks = await compareTree(projectDirOf(projectPath), snapshotPath);
    assert.equal(checks.clean, false);
    assert.deepEqual(checks.mismatched, ["board.eprj3"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("compareTree reports extra half-written files", async () => {
  const { root, projectPath, snapshotPath } = await makeProject();
  try {
    await writeFile(join(projectDirOf(projectPath), "pcb.epcb2"), "{}");
    const checks = await compareTree(projectDirOf(projectPath), snapshotPath);
    assert.equal(checks.clean, false);
    assert.deepEqual(checks.extra, ["pcb.epcb2"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("restoreSnapshot refuses a missing snapshot instead of deleting the project", async () => {
  const { root, projectPath } = await makeProject();
  try {
    await assert.rejects(
      restoreSnapshot({ projectPath, snapshotPath: join(root, "missing") }),
      /snapshot not found/
    );
    assert.equal(await readFile(projectPath, "utf8"), '{"version":"base"}');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
