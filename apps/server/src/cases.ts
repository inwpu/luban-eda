import { access, cp, mkdir, readdir } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { config } from "./config.ts";

async function exists(path: string): Promise<boolean> {
  try {
    await access(path, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolve a case to a project path the local editor can open.
 *
 * - Self-built fixtures are regular `.eprj3` folders; copy them into the
 *   editor's project root so mac/linux clients accept the path.
 * - The official example is loaded from the client's own sample directory; the
 *   repository never redistributes the official binary.
 */
export async function resolveCaseProject(caseId: string): Promise<string | undefined> {
  const fixtureProject = join(config.fixturesDir, caseId, "project");
  if (await exists(fixtureProject)) {
    const root = process.env.LUBAN_PROJECT_ROOT ?? join(homedir(), "Documents", "LCEDA-Pro", "projects");
    const dest = join(root, `luban-${caseId}`);
    if (!(await exists(dest))) {
      await mkdir(root, { recursive: true });
      await cp(fixtureProject, dest, { recursive: true });
    }
    const files = await readdir(dest);
    const manifest = files.find((file) => file.endsWith(".eprj3"));
    if (manifest) return join(dest, manifest);
  }

  if (caseId === "case-official") {
    const official = join(
      homedir(),
      "Documents",
      "LCEDA-Pro",
      "example-projects",
      "示例工程_快速入门.eprj2"
    );
    if (await exists(official)) return official;
  }

  return undefined;
}
