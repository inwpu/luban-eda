/**
 * Build a reproducible evidence index: SHA-256 for every verified artifact.
 * Run: npx tsx scripts/evidence.ts
 */
import { createHash } from "node:crypto";
import { readdir, readFile, stat, writeFile } from "node:fs/promises";
import { join, relative, resolve } from "node:path";

const root = resolve(process.cwd());
const targets = [
  "fixtures/case-official",
  "fixtures/case-self-built",
  "fixtures/case-sensor-node",
  "fixtures/case-mcu-substitution",
  "fixtures/case-usbc-16p",
  "fixtures/case-connector-costdown",
  "fixtures/case-industrial-node",
  "packages/pi-luban/extensions/verify.ts",
  "packages/pi-luban/test/verify.test.ts",
  "apps/server/test/rollback.test.ts"
];

interface Entry {
  path: string;
  bytes: number;
  sha256: string;
}

async function walk(path: string, out: Entry[]): Promise<void> {
  const info = await stat(path).catch(() => undefined);
  if (!info) return;
  if (info.isFile()) {
    const data = await readFile(path);
    out.push({
      path: relative(root, path),
      bytes: data.length,
      sha256: createHash("sha256").update(data).digest("hex")
    });
    return;
  }
  for (const name of await readdir(path)) {
    if (name === "node_modules" || name === ".git") continue;
    await walk(join(path, name), out);
  }
}

const entries: Entry[] = [];
for (const target of targets) await walk(join(root, target), entries);
entries.sort((a, b) => a.path.localeCompare(b.path));

const manifest = {
  generatedAt: new Date().toISOString(),
  count: entries.length,
  totalBytes: entries.reduce((sum, e) => sum + e.bytes, 0),
  entries
};
await writeFile(join(root, "docs", "evidence.json"), JSON.stringify(manifest, null, 2));
console.log(`evidence: ${manifest.count} files, ${(manifest.totalBytes / 1024 / 1024).toFixed(2)} MB`);
