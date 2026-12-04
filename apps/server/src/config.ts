import { fileURLToPath } from "node:url";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const repoRoot = resolve(fileURLToPath(new URL("../../../", import.meta.url)));

function loadLocalEnv(): void {
  const path = resolve(repoRoot, ".env.local");
  if (!existsSync(path)) return;
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
    if (!process.env[key]) process.env[key] = value;
  }
}

loadLocalEnv();

export const config = {
  repoRoot,
  dataDir: process.env.LUBAN_DATA_DIR ?? resolve(repoRoot, "data"),
  webDist: resolve(repoRoot, "apps/web/dist"),
  fixturesDir: resolve(repoRoot, "fixtures"),
  artifactsDir: resolve(repoRoot, "artifacts"),
  port: Number(process.env.LUBAN_PORT ?? 4310),
  host: process.env.LUBAN_HOST ?? "127.0.0.1",
  piBin: process.env.LUBAN_PI_BIN ?? "pi",
  piProvider: process.env.LUBAN_PI_PROVIDER ?? "cc-switch-deep-seek",
  piModel: process.env.LUBAN_PI_MODEL ?? "deepseek-flash",
  piExtension:
    process.env.LUBAN_PI_EXTENSION ??
    resolve(repoRoot, "packages/pi-luban/extensions/luban.ts"),
  piSkill:
    process.env.LUBAN_PI_SKILL ??
    resolve(repoRoot, "packages/pi-luban/skills/hardware-eco"),
  mockDelayMs: Number(process.env.LUBAN_MOCK_DELAY_MS ?? 350)
};
