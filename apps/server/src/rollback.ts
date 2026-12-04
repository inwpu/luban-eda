import { createHash } from "node:crypto";
import { cp, readdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { LcedaCli } from "@luban/eda";

export interface SnapshotRef {
  /** Absolute path passed to eco_snapshot (the .eprj3 manifest). */
  projectPath: string;
  /** Absolute path returned by eco_snapshot. */
  snapshotPath: string;
}

export interface RestoreResult {
  projectDir: string;
  snapshotPath: string;
  mismatched: string[];
  missing: string[];
  extra: string[];
  clean: boolean;
}

export function projectDirOf(projectPath: string): string {
  return dirname(resolve(projectPath));
}

async function listFiles(root: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(root, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const rel = prefix ? join(prefix, entry.name) : entry.name;
    if (entry.isDirectory()) files.push(...(await listFiles(join(root, entry.name), rel)));
    else if (entry.isFile()) files.push(rel);
  }
  return files.sort();
}

async function sha256(path: string): Promise<string> {
  const data = await readFile(path);
  return createHash("sha256").update(data).digest("hex");
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Compare a restored project tree with its snapshot. Any file that differs,
 * disappears or appears is a half-written artifact left by an interrupted run.
 */
export async function compareTree(
  projectDir: string,
  snapshotPath: string
): Promise<Pick<RestoreResult, "mismatched" | "missing" | "extra" | "clean">> {
  const snapshotFiles = await listFiles(snapshotPath);
  const projectFiles = await listFiles(projectDir);
  const snapshotSet = new Set(snapshotFiles);
  const projectSet = new Set(projectFiles);
  const mismatched: string[] = [];
  for (const file of snapshotFiles) {
    if (!projectSet.has(file)) {
      mismatched.push(file);
      continue;
    }
    if ((await sha256(join(snapshotPath, file))) !== (await sha256(join(projectDir, file)))) {
      mismatched.push(file);
    }
  }
  const missing = snapshotFiles.filter((file) => !projectSet.has(file));
  const extra = projectFiles.filter((file) => !snapshotSet.has(file));
  return {
    mismatched,
    missing,
    extra,
    clean: mismatched.length === 0 && missing.length === 0 && extra.length === 0
  };
}

/**
 * Close the editor session opened for a run. An interrupted run leaves the
 * session pointing at the project folder that is about to be replaced, so it
 * must be destroyed before the restore and before the next run reopens it.
 */
export async function closeEditorSession(sessionId: string | undefined): Promise<boolean> {
  if (!sessionId) return false;
  try {
    const cli = await LcedaCli.create({ timeoutMs: 30_000 });
    const result = await cli.close(sessionId);
    return result.ok;
  } catch {
    return false;
  }
}

/**
 * Restore a project from the snapshot taken before the ECO wrote anything.
 * The project root is replaced so no partially written source survives an
 * interrupted run; the caller must close the editor session first.
 */
export async function restoreSnapshot(ref: SnapshotRef): Promise<RestoreResult> {
  const projectDir = projectDirOf(ref.projectPath);
  const snapshotPath = resolve(ref.snapshotPath);
  if (!(await isDirectory(snapshotPath))) {
    throw new Error(`snapshot not found: ${snapshotPath}`);
  }
  await rm(projectDir, { recursive: true, force: true });
  await cp(snapshotPath, projectDir, { recursive: true });
  const comparison = await compareTree(projectDir, snapshotPath);
  return { projectDir, snapshotPath, ...comparison };
}
