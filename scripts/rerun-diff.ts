/**
 * Compare two runs' exported artifacts by content hash.
 *
 * xlsx files embed an export timestamp in docProps/core.xml, so a byte hash
 * differs even when the BOM content is identical. For xlsx we hash every zip
 * entry except that timestamp, and report both hashes.
 *
 * Run: npx tsx scripts/rerun-diff.ts <runA-id> <runB-id>
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const artifactsRoot = join(process.cwd(), "artifacts");

async function sha256File(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

async function normalizedXlsxHash(path: string): Promise<string> {
  // zip filenames like [Content_Types].xml are glob patterns to unzip, so use
  // Python's zipfile for a literal, sorted content hash.
  const script = [
    "import hashlib, sys, zipfile",
    "z = zipfile.ZipFile(sys.argv[1])",
    "h = hashlib.sha256()",
    "for n in sorted(x for x in z.namelist() if x != 'docProps/core.xml' and not x.endswith('/')):",
    "    h.update(n.encode())",
    "    h.update(z.read(n))",
    "print(h.hexdigest())"
  ].join("\n");
  const { stdout } = await execFileAsync("python3", ["-c", script, path]);
  return stdout.trim();
}

async function collect(runId: string): Promise<Map<string, { path: string; bytes: number }>> {
  const files = new Map<string, { path: string; bytes: number }>();
  const dir = join(artifactsRoot, runId, "inspect");
  for (const name of await readdir(dir)) {
    const path = join(dir, name);
    files.set(name, { path, bytes: (await readFile(path)).length });
  }
  return files;
}

const [runA, runB] = process.argv.slice(2);
if (!runA || !runB) {
  console.error("usage: tsx scripts/rerun-diff.ts <runA> <runB>");
  process.exit(2);
}

const a = await collect(runA);
const b = await collect(runB);
const names = [...new Set([...a.keys(), ...b.keys()])].sort();
const entries = [];
for (const name of names) {
  const left = a.get(name);
  const right = b.get(name);
  if (!left || !right) {
    entries.push({ name, same: false, missing: !left ? "runA" : "runB" });
    continue;
  }
  const shaA = await sha256File(left.path);
  const shaB = await sha256File(right.path);
  const xlsx = name.endsWith(".xlsx");
  const contentA = xlsx ? await normalizedXlsxHash(left.path) : shaA;
  const contentB = xlsx ? await normalizedXlsxHash(right.path) : shaB;
  entries.push({
    name,
    same: shaA === shaB,
    sameContent: contentA === contentB,
    bytes: left.bytes,
    sha256: shaA === shaB ? shaA : { runA: shaA, runB: shaB },
    contentSha256: contentA === contentB ? contentA : { runA: contentA, runB: contentB },
    note: xlsx && shaA !== shaB ? "xlsx export timestamp differs; content hash compared without docProps/core.xml" : undefined
  });
}

const summary = {
  generatedAt: new Date().toISOString(),
  runA,
  runB,
  compared: entries.length,
  identicalBytes: entries.every((e) => e.same),
  identicalContent: entries.every((e) => e.sameContent !== false),
  entries
};
await writeFile(join(process.cwd(), "docs", "rerun-diff.json"), JSON.stringify(summary, null, 2));
for (const entry of entries) {
  console.log(`${entry.same ? "same-bytes " : "diff-bytes "}${entry.sameContent ? "same-content " : "DIFF-CONTENT "}${entry.name}`);
}
console.log("identicalContent", summary.identicalContent, "compared", summary.compared);
