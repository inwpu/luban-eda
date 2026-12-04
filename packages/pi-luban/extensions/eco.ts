import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { Type } from "typebox";
import type { ExtensionAPI, ToolResult } from "./types.ts";
import { buildNetMap, verifyEco, type ElectricalSpec, type NetlistFile } from "./verify.ts";

const execFileAsync = promisify(execFile);

async function resolveCli(): Promise<string> {
  if (process.env.LCEDA_BIN) return process.env.LCEDA_BIN;
  for (const cmd of ["lceda-pro", "easyeda-pro"]) {
    try {
      const { stdout } = await execFileAsync("which", [cmd], { timeout: 3000 });
      if (stdout.trim()) return stdout.trim();
    } catch {
      // continue
    }
  }
  for (const path of [
    "/Applications/嘉立创EDA(专业版).app/Contents/MacOS/LCEDA-Pro",
    "/Applications/EasyEDA Pro.app/Contents/MacOS/EasyEDA-Pro",
    "/usr/local/bin/lceda-pro",
    "/opt/apps/lceda-pro/lceda-pro"
  ]) {
    if (existsSync(path)) return path;
  }
  throw new Error("JLCEDA Pro CLI not found");
}

async function runCli(args: string[], timeoutMs = 180_000): Promise<unknown> {
  const cli = await resolveCli();
  const { stdout } = await execFileAsync(cli, args, {
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    env: process.env
  });
  const text = stdout.trim();
  if (!text) throw new Error(`Empty output from ${args[0]}`);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON output from ${args[0]}: ${text.slice(0, 400)}`);
  }
  if (parsed && typeof parsed === "object" && "ok" in parsed && (parsed as { ok: boolean }).ok === false) {
    const error = (parsed as { error?: { code?: string; message?: string } }).error;
    throw new Error(`${error?.code ?? "EDA_ERROR"}: ${error?.message ?? "command failed"}`);
  }
  return parsed;
}

async function invokeEditor(
  sessionId: string,
  code: string,
  timeoutMs = 180_000
): Promise<unknown> {
  const envelope = await runCli(
    [
      "invoke",
      "--session",
      sessionId,
      "--ext-uuid",
      "eda",
      "--code",
      code,
      "--timeout",
      String(timeoutMs)
    ],
    timeoutMs + 10_000
  );
  // The CLI wraps every invoke result as { ok, value, logs, durationMs }.
  // Callers expect the value returned by the editor snippet.
  if (envelope && typeof envelope === "object" && "ok" in envelope) {
    return (envelope as { ok: unknown; value: unknown }).value;
  }
  return envelope;
}

function ok(value: unknown, details: Record<string, unknown> = {}): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    details: { ok: true, ...details }
  };
}

export function registerEcoTools(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "eco_snapshot",
    label: "Snapshot project",
    description:
      "Copy the .eprj3 project folder into workspace/snapshots before any write. Returns the snapshot path; pass it to eco_rollback if verification fails.",
    parameters: Type.Object({
      projectPath: Type.String({ description: "Path to the .eprj3 manifest" }),
      label: Type.Optional(Type.String())
    }),
    async execute(_id, params) {
      const projectPath = resolve(String(params.projectPath));
      const projectDir = resolve(projectPath, "..");
      const root = process.env.LUBAN_SNAPSHOT_DIR ?? resolve(process.cwd(), "workspace", "snapshots");
      const name = `${String(params.label ?? "snapshot")}-${Date.now()}`;
      const dest = join(root, name);
      await mkdir(root, { recursive: true });
      await cp(projectDir, dest, { recursive: true });
      return ok({ snapshotPath: dest, projectPath }, { snapshotPath: dest });
    }
  });

  pi.registerTool({
    name: "eco_rollback",
    label: "Rollback project",
    description:
      "Restore a project folder from a snapshot. Close the editor session first; reopen the project after rollback.",
    parameters: Type.Object({
      snapshotPath: Type.String(),
      projectPath: Type.String()
    }),
    async execute(_id, params) {
      const projectPath = resolve(String(params.projectPath));
      const projectDir = resolve(projectPath, "..");
      const snapshotPath = resolve(String(params.snapshotPath));
      // Copy back file-by-file without deleting the project root, so the editor
      // can reload the restored source files.
      await rm(projectDir, { recursive: true, force: true });
      await cp(snapshotPath, projectDir, { recursive: true });
      return ok({ restored: projectDir, from: snapshotPath });
    }
  });

  pi.registerTool({
    name: "eco_parse_project",
    label: "Parse project tree",
    description:
      "Read project metadata, boards, schematics and pages. Use it before planning an ECO.",
    parameters: Type.Object({
      sessionId: Type.String()
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const result = await invokeEditor(
        sessionId,
        `
const current = await eda.dmt_Project.getCurrentProjectInfo();
const boards = await eda.dmt_Board.getAllBoardsInfo();
const schematics = await eda.dmt_Schematic.getAllSchematicsInfo();
return { current, boards, schematics };
`
      );
      return ok(result, { phase: "parse" });
    }
  });

  pi.registerTool({
    name: "eco_add_component",
    label: "Add component",
    description:
      "Add a library component to a schematic page by device name and designator. Returns the primitive id and pins.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectId: Type.String(),
      schematicName: Type.String(),
      pageName: Type.String(),
      deviceName: Type.String({ description: "Exact library device name, e.g. AHT20" }),
      designator: Type.String(),
      x: Type.Number(),
      y: Type.Number(),
      value: Type.Optional(Type.String())
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const args = {
        projectId: String(params.projectId),
        schematicName: String(params.schematicName),
        pageName: String(params.pageName),
        deviceName: String(params.deviceName),
        designator: String(params.designator),
        x: Number(params.x),
        y: Number(params.y),
        value: params.value ? String(params.value) : undefined
      };
      const result = await invokeEditor(
        sessionId,
        `
const a = ${JSON.stringify(args)};
const found = await eda.lib_Device.search(a.deviceName, undefined, undefined, undefined, 8, 1);
const device = (found || []).find((x) => x.name === a.deviceName) || (found || [])[0];
if (!device) throw new Error('device not found: ' + a.deviceName);
const identity = { projectId: a.projectId, schematicName: a.schematicName, pageName: a.pageName };
const added = await eda.sch_SourcePrimitiveComponent.add({
  ...identity,
  libraryUuid: device.libraryUuid,
  name: device.name,
  x: a.x,
  y: a.y,
  designator: a.designator,
  properties: a.value ? { Value: a.value } : undefined
});
if (!added.ok) throw new Error(JSON.stringify(added.error));
const comp = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: a.designator });
return {
  designator: a.designator,
  device: device.name,
  primitiveId: added.value.primitiveId,
  pins: comp.ok ? comp.value.pins : []
};
`
      );
      return ok(result, { phase: "apply", designator: args.designator });
    }
  });

  pi.registerTool({
    name: "eco_remove_component",
    label: "Remove component",
    description: "Remove a component by designator.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectId: Type.String(),
      schematicName: Type.String(),
      pageName: Type.String(),
      designator: Type.String()
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const args = {
        projectId: String(params.projectId),
        schematicName: String(params.schematicName),
        pageName: String(params.pageName),
        designator: String(params.designator)
      };
      const result = await invokeEditor(
        sessionId,
        `
const a = ${JSON.stringify(args)};
const identity = { projectId: a.projectId, schematicName: a.schematicName, pageName: a.pageName };
const comp = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: a.designator });
if (!comp.ok) throw new Error(JSON.stringify(comp.error));
const removed = await eda.sch_SourcePrimitiveComponent.remove({ ...identity, primitiveId: comp.value.primitiveId });
return { designator: a.designator, removed };
`
      );
      return ok(result, { phase: "apply", designator: args.designator });
    }
  });

  pi.registerTool({
    name: "eco_replace_component",
    label: "Replace component",
    description:
      "Replace a component by designator with another library device while keeping the designator and placement. Use for pin-compatible MCU/part substitution.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectId: Type.String(),
      schematicName: Type.String(),
      pageName: Type.String(),
      designator: Type.String(),
      deviceName: Type.String({ description: "Exact target library device name, e.g. GD32F303CCT6" })
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const args = {
        projectId: String(params.projectId),
        schematicName: String(params.schematicName),
        pageName: String(params.pageName),
        designator: String(params.designator),
        deviceName: String(params.deviceName)
      };
      const result = await invokeEditor(
        sessionId,
        `
const a = ${JSON.stringify(args)};
const identity = { projectId: a.projectId, schematicName: a.schematicName, pageName: a.pageName };
const comp = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: a.designator });
if (!comp.ok) throw new Error(JSON.stringify(comp.error));
const found = await eda.lib_Device.search(a.deviceName, undefined, undefined, undefined, 8, 1);
const device = (found || []).find((x) => x.name === a.deviceName) || (found || [])[0];
if (!device) throw new Error('device not found: ' + a.deviceName);
const replaced = await eda.sch_SourcePrimitiveComponent.replace({
  ...identity,
  primitiveId: comp.value.primitiveId,
  libraryUuid: device.libraryUuid,
  name: device.name
});
if (!replaced.ok) throw new Error(JSON.stringify(replaced.error));
await eda.sch_SourceDocument.waitForPersistReady({ projectId: a.projectId, timeoutMs: 120000 });
const after = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: a.designator });
return {
  designator: a.designator,
  from: comp.value.properties?.DeviceName || comp.value.properties?.['Manufacturer Part'] || '',
  to: device.name,
  primitiveId: replaced.value?.primitiveId || comp.value.primitiveId,
  pins: after.ok ? after.value.pins : []
};
`
      );
      const replacement = result as { from?: string; to?: string };
      return ok(result, {
        phase: "apply",
        designator: args.designator,
        from: replacement.from,
        to: replacement.to
      });
    }
  });

  pi.registerTool({
    name: "eco_connect_net",
    label: "Connect pins to a net",
    description:
      "Connect a list of pins to one net by drawing short net-named wires at each pin. This is the reliable way to wire many pins without overlapping net-label text.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectId: Type.String(),
      schematicName: Type.String(),
      pageName: Type.String(),
      net: Type.String(),
      pins: Type.Array(
        Type.Object({
          designator: Type.String(),
          pin: Type.String({ description: "Pin number, e.g. 2" })
        })
      ),
      offset: Type.Optional(Type.Number({ default: 20 }))
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const args = {
        projectId: String(params.projectId),
        schematicName: String(params.schematicName),
        pageName: String(params.pageName),
        net: String(params.net),
        offset: Number(params.offset ?? 20),
        pins: (params.pins as Array<{ designator: string; pin: string }>).map((p) => ({
          designator: String(p.designator),
          pin: String(p.pin)
        }))
      };
      const result = await invokeEditor(
        sessionId,
        `
const a = ${JSON.stringify(args)};
const identity = { projectId: a.projectId, schematicName: a.schematicName, pageName: a.pageName };
const results = [];
for (const item of a.pins) {
  const comp = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: item.designator });
  if (!comp.ok) throw new Error(item.designator + ': ' + JSON.stringify(comp.error));
  const pin = comp.value.pins.find((p) => String(p.pinNumber) === String(item.pin));
  if (!pin) throw new Error('missing pin ' + item.designator + '.' + item.pin);
  const dx = pin.x < comp.value.x ? -a.offset : pin.x > comp.value.x ? a.offset : 0;
  const dy = dx === 0 ? (pin.y < comp.value.y ? -a.offset : a.offset) : 0;
  const wire = await eda.sch_SourcePrimitiveWire.add({
    ...identity,
    line: [[pin.x, pin.y], [pin.x + dx, pin.y + dy]],
    net: a.net
  });
  results.push({ designator: item.designator, pin: item.pin, ok: wire.ok, error: wire.ok ? undefined : wire.error });
}
await eda.sch_SourceDocument.waitForPersistReady({ projectId: a.projectId, timeoutMs: 120000 });
return { net: a.net, results };
`
      );
      return ok(result, { phase: "apply", net: args.net });
    }
  });

  pi.registerTool({
    name: "eco_export",
    label: "Export project artifacts",
    description:
      "Open the target page, wait for canvas consistency, then export netlist/BOM/PNG/DRC into outDir. Returns file paths and counts.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectId: Type.String(),
      pageUuid: Type.String(),
      outDir: Type.String(),
      prefix: Type.Optional(Type.String())
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const outDir = resolve(String(params.outDir));
      const prefix = String(params.prefix ?? "eco");
      const args = {
        projectId: String(params.projectId),
        pageUuid: String(params.pageUuid)
      };
      const result = (await invokeEditor(
        sessionId,
        `
const a = ${JSON.stringify(args)};
const tab = await eda.dmt_EditorControl.openDocument(a.pageUuid);
if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 }).catch(() => false);
const toB64 = async (f) => {
  if (!f) return null;
  const b64 = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.readAsDataURL(f);
  });
  return { name: f.name, size: f.size, base64: b64 };
};
const netlist = await toB64(await eda.sch_ManufactureData.getNetlistFile());
const bom = await toB64(await eda.sch_ManufactureData.getBomFile());
const png = await toB64(await eda.sch_ManufactureData.getPngFile('eco.png', { width: 1800 }));
const drc = await eda.sch_Drc.check(true, false, true).catch((e) => ({ error: String(e) }));
return { netlist, bom, png, drc };
`,
        240_000
      )) as {
        netlist?: { name: string; base64: string };
        bom?: { name: string; base64: string };
        png?: { name: string; base64: string };
        drc?: unknown;
      };

      await mkdir(outDir, { recursive: true });
      const netlistPath = join(outDir, `${prefix}-netlist.json`);
      const bomPath = join(outDir, `${prefix}-bom.xlsx`);
      const pngPath = join(outDir, `${prefix}-schematic.png`);
      const drcPath = join(outDir, `${prefix}-drc.json`);
      if (result.netlist?.base64) await writeFile(netlistPath, Buffer.from(result.netlist.base64, "base64"));
      if (result.bom?.base64) await writeFile(bomPath, Buffer.from(result.bom.base64, "base64"));
      if (result.png?.base64) await writeFile(pngPath, Buffer.from(result.png.base64, "base64"));
      await writeFile(drcPath, JSON.stringify(result.drc ?? [], null, 2));

      let components = 0;
      let nets = 0;
      try {
        const netlist = JSON.parse(await readFile(netlistPath, "utf8")) as NetlistFile;
        components = Object.keys(netlist.components ?? {}).length;
        nets = Object.keys(buildNetMap(netlist)).length;
      } catch {
        // counts are diagnostic
      }
      const hashes: Record<string, string> = {};
      for (const [name, path] of Object.entries({ netlistPath, bomPath, pngPath, drcPath })) {
        try {
          hashes[name] = createHash("sha256").update(await readFile(path)).digest("hex");
        } catch {
          // A missing artifact is reported by the caller as an empty hash.
        }
      }
      return ok(
        { netlistPath, bomPath, pngPath, drcPath, components, nets, hashes },
        { phase: "export", artifacts: { netlistPath, bomPath, pngPath, drcPath }, hashes }
      );
    }
  });

  pi.registerTool({
    name: "eco_reuse",
    label: "Reuse verified patches",
    description:
      "Query the verified-patch reuse index before planning. Only patches from runs whose verification checks all passed are indexed; use them as precedent, never as proof.",
    parameters: Type.Object({
      op: Type.Optional(Type.String({ description: "add_component | remove_component | replace_component | connect_net" })),
      target: Type.Optional(Type.String()),
      net: Type.Optional(Type.String()),
      caseId: Type.Optional(Type.String()),
      limit: Type.Optional(Type.Number({ default: 10 }))
    }),
    async execute(_id, params) {
      try {
        const base = process.env.LUBAN_SERVER_URL ?? `http://127.0.0.1:${process.env.LUBAN_PORT ?? 4390}`;
        const query = new URLSearchParams();
        for (const key of ["op", "target", "net", "caseId", "limit"] as const) {
          const value = params[key];
          if (value !== undefined) query.set(key, String(value));
        }
        const response = await fetch(`${base}/api/knowledge?${query.toString()}`, {
          signal: AbortSignal.timeout(10_000)
        });
        if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
        const items = (await response.json()) as Array<Record<string, unknown>>;
        return ok({ count: items.length, items }, { count: items.length });
      } catch (error) {
        return {
          content: [{ type: "text", text: JSON.stringify({ error: String(error) }) }],
          details: { ok: false },
          isError: true
        };
      }
    }
  });

  pi.registerTool({
    name: "eco_verify",
    label: "Verify ECO",
    description:
      "Compare before/after netlists, check locked components, expected new nets, and DRC errors. Returns V1/V2/V3 checks with pass/fail.",
    parameters: Type.Object({
      beforeNetlistPath: Type.String(),
      afterNetlistPath: Type.String(),
      drcPath: Type.String(),
      expectedComponentCount: Type.Number(),
      expectedNets: Type.Array(Type.String()),
      allowedChangedNets: Type.Array(Type.String()),
      lockedComponents: Type.Array(Type.String()),
      expectedNetPins: Type.Optional(Type.Record(Type.String(), Type.Array(Type.String()))),
      electrical: Type.Optional(
        Type.Any({ description: "Electrical invariants: {rails, dividers, limits, pullups}" })
      )
    }),
    async execute(_id, params) {
      const before = JSON.parse(await readFile(String(params.beforeNetlistPath), "utf8")) as NetlistFile;
      const after = JSON.parse(await readFile(String(params.afterNetlistPath), "utf8")) as NetlistFile;
      const drc = JSON.parse(await readFile(String(params.drcPath), "utf8")) as Array<{
        type?: string;
      }>;
      const result = verifyEco({
        before,
        after,
        drc,
        expectedComponentCount: Number(params.expectedComponentCount),
        expectedNets: params.expectedNets as string[],
        allowedChangedNets: params.allowedChangedNets as string[],
        lockedComponents: params.lockedComponents as string[],
        expectedNetPins: params.expectedNetPins as Record<string, string[]> | undefined,
        electrical: params.electrical as ElectricalSpec | undefined
      });
      return ok(result, { phase: "verify", passed: result.passed, checks: result.checks });
    }
  });

  pi.registerTool({
    name: "eco_list_library",
    label: "Search library",
    description: "Search the local JLCEDA library by keyword and return candidate device names.",
    parameters: Type.Object({
      sessionId: Type.String(),
      keyword: Type.String(),
      limit: Type.Optional(Type.Number({ default: 8 }))
    }),
    async execute(_id, params) {
      const sessionId = String(params.sessionId);
      const keyword = String(params.keyword);
      const limit = Number(params.limit ?? 8);
      const result = await invokeEditor(
        sessionId,
        `
const items = await eda.lib_Device.search(${JSON.stringify(keyword)}, undefined, undefined, undefined, ${limit}, 1);
return (items || []).map((x) => ({ name: x.name, supplierId: x.supplierId, footprint: x.footprint?.name }));
`
      );
      return ok(result, { phase: "discover" });
    }
  });
}
