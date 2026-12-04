/**
 * Board-from-scratch tools: create a project, place parts, label nets, sync and
 * route the PCB, export manufacturing data and open the 3D preview.
 *
 * These tools are how the agent builds a board that did not exist before, as
 * opposed to the eco_* tools which change an existing project.
 */
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { promisify } from "node:util";
import { Type } from "typebox";
import type { ExtensionAPI, ToolResult } from "./types.ts";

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
  const parsed = JSON.parse(text) as {
    ok?: boolean;
    value?: unknown;
    error?: { code?: string; message?: string };
  };
  if (parsed.ok === false) {
    throw new Error(`${parsed.error?.code ?? "EDA_ERROR"}: ${parsed.error?.message ?? "command failed"}`);
  }
  return parsed.value;
}

async function invokeEditor<T = unknown>(
  sessionId: string,
  code: string,
  timeoutMs = 300_000
): Promise<T> {
  return (await runCli(
    ["invoke", "--session", sessionId, "--ext-uuid", "eda", "--code", code, "--timeout", String(timeoutMs)],
    timeoutMs + 10_000
  )) as T;
}

function ok(value: unknown, details: Record<string, unknown> = {}): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(value, null, 2) }],
    details: { ok: true, ...details }
  };
}

function fail(message: string, extra: Record<string, unknown> = {}): ToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify({ error: message, ...extra }, null, 2) }],
    details: { ok: false, ...extra },
    isError: true
  };
}

const identityArgs = {
  sessionId: Type.String(),
  projectUuid: Type.String(),
  schematicName: Type.String(),
  pageName: Type.String()
};

export function registerBoardTools(pi: ExtensionAPI): void {
  pi.registerTool({
    name: "board_create_project",
    label: "Create board project",
    description:
      "Create a new .eprj3 project with one board (schematic page + PCB) and return the project/schematic/page/pcb ids. Open the returned project before placing parts.",
    parameters: Type.Object({
      sessionId: Type.String(),
      name: Type.String({ description: "Friendly project name" }),
      description: Type.Optional(Type.String())
    }),
    async execute(_id, params) {
      try {
        const result = await invokeEditor<{
          projectUuid: string;
          boardName: string;
          identity: { projectId: string; schematicName: string; pageName: string };
          pcbUuid: string;
          pageUuid: string;
        }>(
          String(params.sessionId),
          `
const projectUuid = await eda.dmt_Project.createProject(${JSON.stringify(String(params.name))}, undefined, undefined, undefined, ${JSON.stringify(String(params.description ?? "Agent-built board"))});
if (!projectUuid) throw new Error('createProject returned undefined');
await new Promise((res)=>setTimeout(res,2000));
await eda.dmt_Project.openProject(projectUuid);
await new Promise((res)=>setTimeout(res,3000));
await eda.dmt_Project.waitForReady().catch(()=>false);
const boardName = await eda.dmt_Board.createBoard();
await new Promise((res)=>setTimeout(res,3000));
await eda.dmt_Project.waitForReady().catch(()=>false);
const boards = await eda.dmt_Board.getAllBoardsInfo();
const board = boards.find(b=>b.name===boardName) ?? boards[boards.length-1];
const page = board.schematic.page[0];
const identity = { projectId: projectUuid, schematicName: board.schematic.name, pageName: page.name };
const tab = await eda.dmt_EditorControl.openDocument(page.uuid);
if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
return { projectUuid, boardName: board.name, identity, pcbUuid: board.pcb.uuid, pageUuid: page.uuid };
`,
          240_000
        );
        return ok(result, { projectUuid: result.projectUuid });
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_add_parts",
    label: "Place schematic parts",
    description:
      "Place devices on a schematic page by C-number or exact device name. Returns per-part pin counts and positions.",
    parameters: Type.Object({
      ...identityArgs,
      parts: Type.Array(
        Type.Object({
          designator: Type.String(),
          supplierId: Type.String({ description: "LCSC C-number, e.g. C2844011" }),
          value: Type.Optional(Type.String()),
          x: Type.Number(),
          y: Type.Number()
        })
      )
    }),
    async execute(_id, params) {
      try {
        const result = await invokeEditor<{ placed: number; missing: Array<{ designator: string; error: string }>; parts: unknown[] }>(
          String(params.sessionId),
          `
const identity = { projectId: ${JSON.stringify(params.projectUuid)}, schematicName: ${JSON.stringify(params.schematicName)}, pageName: ${JSON.stringify(params.pageName)} };
const parts = ${JSON.stringify(params.parts)};
const libUuid = await eda.lib_LibrariesList.getSystemLibraryUuid();
const placed = [];
const missing = [];
for (const p of parts) {
  const found = await eda.lib_Device.searchByProperties({ supplierId: p.supplierId }, undefined, undefined, undefined, 3, 1);
  const dev = found?.[0];
  if (!dev) { missing.push({ designator: p.designator, error: 'device not found' }); continue; }
  const res = await eda.sch_SourcePrimitiveComponent.add({ ...identity, libraryUuid: libUuid, name: dev.name, x: p.x, y: p.y, designator: p.designator });
  if (!res.ok) { missing.push({ designator: p.designator, error: JSON.stringify(res.error) }); continue; }
  if (p.value) await eda.sch_SourcePrimitiveComponent.update({ ...identity, primitiveId: res.value.primitiveId, properties: { Value: p.value } }).catch(()=>false);
  placed.push({ designator: p.designator, device: dev.name, footprint: dev.footprint?.name, primitiveId: res.value.primitiveId });
}
await eda.sch_SourceDocument.waitForPersistReady({ projectId: identity.projectId, timeoutMs: 180000 }).catch(()=>false);
const comps = [];
for (const p of placed) {
  const c = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: p.designator });
  if (c.ok) comps.push({ ...p, x: c.value.x, y: c.value.y, pins: c.value.pins.map(pin=>({ n: String(pin.pinNumber), x: pin.x, y: pin.y })) });
}
return { placed: placed.length, missing, parts: comps };
`
        );
        return ok(result, { placed: result.placed });
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_label_nets",
    description:
      "Attach net labels to component pins (net -> [\"R1.1\", \"U1.28\"]). Reads pins from the project, rotates labels outward and returns any conflicts.",
    parameters: Type.Object({
      ...identityArgs,
      nets: Type.Record(Type.String(), Type.Array(Type.String()))
    }),
    label: "Label schematic nets",
    async execute(_id, params) {
      try {
        const result = await invokeEditor<{ labeled: number; conflicts: Array<{ ref: string; net: string; error: string }>; designators: number }>(
          String(params.sessionId),
          `
const identity = { projectId: ${JSON.stringify(params.projectUuid)}, schematicName: ${JSON.stringify(params.schematicName)}, pageName: ${JSON.stringify(params.pageName)} };
const nets = ${JSON.stringify(params.nets)};
const designators = new Set();
for (const refs of Object.values(nets)) for (const ref of refs) designators.add(ref.slice(0, ref.lastIndexOf('.')));
const lookup = new Map();
for (const d of designators) {
  const c = await eda.sch_SourcePrimitiveComponent.get({ ...identity, designator: d });
  if (!c.ok) continue;
  for (const pin of c.value.pins) lookup.set(d + '.' + String(pin.pinNumber), { x: pin.x, y: pin.y, cx: c.value.x, cy: c.value.y });
}
let labeled = 0;
const conflicts = [];
for (const [net, refs] of Object.entries(nets)) {
  for (const ref of refs) {
    const p = lookup.get(ref);
    if (!p) { conflicts.push({ ref, net, error: 'pin not found' }); continue; }
    let rot = 0;
    if (p.x < p.cx) rot = 180; else if (p.x > p.cx) rot = 0;
    else if (p.y < p.cy) rot = 90; else if (p.y > p.cy) rot = 270;
    const res = await eda.sch_SourcePrimitiveAttribute.addNetLabel({ ...identity, net, x: p.x, y: p.y, rotation: rot });
    if (res.ok) labeled++; else conflicts.push({ ref, net, error: JSON.stringify(res.error) });
  }
}
await eda.sch_SourceDocument.waitForPersistReady({ projectId: identity.projectId, timeoutMs: 240000 }).catch(()=>false);
await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 120000 }).catch(()=>false);
return { labeled, conflicts, designators: designators.size };
`
        );
        return ok(result, { labeled: result.labeled, conflicts: result.conflicts.length });
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_export_netlist",
    description:
      "Export netlist/BOM/PNG/DRC into outDir, write the files, and return component/net/DRC counts plus paths.",
    parameters: Type.Object({
      ...identityArgs,
      outDir: Type.String(),
      prefix: Type.Optional(Type.String())
    }),
    label: "Export netlist and DRC",
    async execute(_id, params) {
      try {
        const prefix = String(params.prefix ?? "board");
        const result = await invokeEditor<{
          components: number;
          nets: number;
          drc: unknown;
          files: { netlist?: string; bom?: string; png?: string };
        }>(
          String(params.sessionId),
          `
const identity = { projectId: ${JSON.stringify(params.projectUuid)}, schematicName: ${JSON.stringify(params.schematicName)}, pageName: ${JSON.stringify(params.pageName)} };
const prefix = ${JSON.stringify(prefix)};
await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 120000 }).catch(()=>false);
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
const png = await toB64(await eda.sch_ManufactureData.getPngFile(prefix + '.png', { width: 2200 }));
const drc = await eda.sch_Drc.check(true, false, true).catch((e)=>({ error: String(e) }));
let components = 0, nets = 0;
try {
  const text = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsText(new Blob([Uint8Array.from(atob(netlist.base64), c => c.charCodeAt(0))]));
  });
  const nl = JSON.parse(text);
  components = Object.keys(nl.components ?? {}).length;
  const set = new Set();
  for (const c of Object.values(nl.components ?? {})) for (const pin of Object.values(c.pinInfoMap ?? {})) if (pin.net) set.add(pin.net);
  nets = set.size;
} catch {}
return { components, nets, drc, files: { netlist: netlist?.base64, bom: bom?.base64, png: png?.base64 } };
`
        );
        const { mkdir, writeFile } = await import("node:fs/promises");
        const { join } = await import("node:path");
        const dir = String(params.outDir);
        await mkdir(dir, { recursive: true });
        const written: string[] = [];
        const map: Array<[string, string | undefined]> = [
          [`${prefix}-netlist.json`, result.files.netlist],
          [`${prefix}-bom.xlsx`, result.files.bom],
          [`${prefix}.png`, result.files.png]
        ];
        for (const [name, data] of map) {
          if (!data) continue;
          await writeFile(join(dir, name), Buffer.from(data, "base64"));
          written.push(join(dir, name));
        }
        const drcPath = join(dir, `${prefix}-drc.json`);
        await writeFile(drcPath, JSON.stringify(result.drc ?? [], null, 2));
        written.push(drcPath);
        return ok(
          { components: result.components, nets: result.nets, drcCount: Array.isArray(result.drc) ? result.drc.length : null, files: written },
          { components: result.components, nets: result.nets, files: written }
        );
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_sync_pcb",
    label: "Sync and place PCB",
    description:
      "Create the board outline (mm), import schematic changes into the PCB, and apply component placements (mm -> mil). Returns component count and layout DRC.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectUuid: Type.String(),
      schematicName: Type.String(),
      boardMm: Type.Object({ width: Type.Number(), height: Type.Number() }),
      placements: Type.Record(
        Type.String(),
        Type.Object({ x: Type.Number(), y: Type.Number(), rotation: Type.Optional(Type.Number()) })
      ),
      marginMil: Type.Optional(Type.Number())
    }),
    async execute(_id, params) {
      try {
        const result = await invokeEditor<{ imported: boolean; placed: number; missing: string[]; drcTotal: number; drcCounts: Record<string, number> }>(
          String(params.sessionId),
          `
const projectUuid = ${JSON.stringify(params.projectUuid)};
const schName = ${JSON.stringify(params.schematicName)};
const boards = await eda.dmt_Board.getAllBoardsInfo();
const board = boards.find(b=>b.schematic?.name===schName) ?? boards[0];
const tab = await eda.dmt_EditorControl.openDocument(board.pcb.uuid);
if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
const margin = ${Number(params.marginMil ?? 100)};
const widthMil = Math.round(${Number((params.boardMm as { width: number }).width)} / 0.0254);
const heightMil = Math.round(${Number((params.boardMm as { height: number }).height)} / 0.0254);
const poly = eda.pcb_MathPolygon.createPolygon([margin, margin, 'L', margin + widthMil, margin, margin + widthMil, margin + heightMil, margin, margin + heightMil, margin, margin]);
await eda.pcb_PrimitivePolyline.create('', 11, poly, 10, false);
await eda.pcb_Document.clearRouting('all').catch(()=>false);
const vias = await eda.pcb_PrimitiveVia.getAllPrimitiveId();
if (vias.length) await eda.pcb_PrimitiveVia.delete(vias);
for (const kind of ['pcb_PrimitiveLine','pcb_PrimitiveArc','pcb_PrimitiveFill']) {
  try { const ids = await eda[kind].getAllPrimitiveId(); if (ids.length) await eda[kind].delete(ids); } catch {}
}
const imported = await eda.pcb_Document.importChanges(board.schematic.uuid, true);
await new Promise((res)=>setTimeout(res,3000));
const placements = ${JSON.stringify(params.placements)};
const comps = await eda.pcb_PrimitiveComponent.getAll();
const missing = [];
let placed = 0;
for (const [d, pos] of Object.entries(placements)) {
  const c = comps.find(x=>String(x.designator||x.props?.Designator)===d);
  if (!c) { missing.push(d); continue; }
  await eda.pcb_PrimitiveComponent.modify(c.primitiveId, { x: pos.x, y: pos.y, rotation: pos.rotation ?? 0 });
  placed++;
}
await eda.pcb_Document.save().catch(()=>false);
await new Promise((res)=>setTimeout(res,1200));
const drc = await eda.pcb_Drc.checkDetailed({});
const drcCounts = {};
for (const v of (drc?.violations||[])) { const k=(v.errorType||'?')+'/'+(v.ruleName||'?'); drcCounts[k]=(drcCounts[k]||0)+1; }
return { imported, placed, missing, drcTotal: drc?.totalCount ?? 0, drcCounts };
`
        );
        return ok(result, { placed: result.placed, missing: result.missing.length });
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_route_pcb",
    label: "Autoroute PCB",
    description:
      "Run the classic autorouter on every net, then report tracks, vias and DRC. Use optimization=1 for reproducible results.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectUuid: Type.String(),
      schematicName: Type.String(),
      optimization: Type.Optional(Type.Number())
    }),
    async execute(_id, params) {
      try {
        const result = await invokeEditor<{ state: string; tracks: number; vias: number; drcTotal: number; drcCounts: Record<string, number> }>(
          String(params.sessionId),
          `
const projectUuid = ${JSON.stringify(params.projectUuid)};
const schName = ${JSON.stringify(params.schematicName)};
const boards = await eda.dmt_Board.getAllBoardsInfo();
const board = boards.find(b=>b.schematic?.name===schName) ?? boards[0];
const tab = await eda.dmt_EditorControl.openDocument(board.pcb.uuid);
if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
const netNames = await eda.pcb_Net.getAllNetsName();
const job = await eda.pcb_Document.startAutoRouting({ RoutingNets: netNames, optimization: ${Number(params.optimization ?? 1)} });
let status = null;
for (let i=0;i<180;i++) {
  status = await eda.pcb_Document.getAutoJobStatus(job.jobId);
  const s = String(status?.state ?? status?.status ?? '');
  if (['completed','failed','cancelled','canceled'].includes(s)) break;
  await new Promise((res)=>setTimeout(res,5000));
}
await eda.pcb_Document.save().catch(()=>false);
const tracks = (await eda.pcb_PrimitiveLine.getAll()).length;
const vias = (await eda.pcb_PrimitiveVia.getAll()).length;
const drc = await eda.pcb_Drc.checkDetailed({});
const drcCounts = {};
for (const v of (drc?.violations||[])) { const k=(v.errorType||'?')+'/'+(v.ruleName||'?'); drcCounts[k]=(drcCounts[k]||0)+1; }
return { state: String(status?.state ?? status?.status ?? 'unknown'), tracks, vias, drcTotal: drc?.totalCount ?? 0, drcCounts };
`,
          1_200_000
        );
        return ok(result, { tracks: result.tracks, vias: result.vias, drcTotal: result.drcTotal });
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_export_pcb",
    label: "Export PCB manufacturing files",
    description:
      "Export Gerber, pick-and-place, BOM, PDF and STEP (3D) into outDir. Returns file names and byte sizes.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectUuid: Type.String(),
      schematicName: Type.String(),
      outDir: Type.String(),
      includeStep: Type.Optional(Type.Boolean({ description: "STEP is large (>8MB); default false, use board_export_step" }))
    }),
    async execute(_id, params) {
      try {
        const result = await invokeEditor<{
          files: Array<{ kind: string; name: string; base64: string; size: number }>;
          errors: string[];
        }>(
          String(params.sessionId),
          `
const schName = ${JSON.stringify(params.schematicName)};
const includeStep = ${Boolean(params.includeStep ?? false)};
const boards = await eda.dmt_Board.getAllBoardsInfo();
const board = boards.find(b=>b.schematic?.name===schName) ?? boards[0];
const tab = await eda.dmt_EditorControl.openDocument(board.pcb.uuid);
if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
await eda.pcb_Document.save().catch(()=>false);
const toB64 = async (f) => {
  if (!f) return null;
  const b64 = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.readAsDataURL(f);
  });
  return { name: f.name, size: f.size, base64: b64 };
};
const files = [];
const errors = [];
const pack = async (kind, name, f) => {
  const data = await toB64(f);
  if (!data?.base64) { errors.push(kind + ': empty'); return; }
  files.push({ kind, name, base64: data.base64, size: data.size });
};
await pack('gerber', 'gerber.zip', await eda.pcb_ManufactureData.getGerberFile('router-gerber').catch((e)=>{errors.push('gerber: '+String(e)); return null;}));
await pack('pnp', 'pick-and-place.csv', await eda.pcb_ManufactureData.getPickAndPlaceFile('router-pnp').catch((e)=>{errors.push('pnp: '+String(e)); return null;}));
await pack('bom', 'pcb-bom.xlsx', await eda.pcb_ManufactureData.getBomFile('router-bom').catch((e)=>{errors.push('bom: '+String(e)); return null;}));
await pack('pdf', 'pcb.pdf', await eda.pcb_ManufactureData.getPdfFile('router-pcb').catch((e)=>{errors.push('pdf: '+String(e)); return null;}));
if (includeStep) await pack('step', 'board.step', await eda.pcb_ManufactureData.get3DFile('LubanRouter', 'step', ['Component Model'], 'Outfit', true).catch((e)=>{errors.push('step: '+String(e)); return null;}));
return { files, errors };
`,
          900_000
        );
        const { mkdir, writeFile } = await import("node:fs/promises");
        const { join } = await import("node:path");
        await mkdir(String(params.outDir), { recursive: true });
        const written = [];
        for (const file of result.files) {
          await writeFile(join(String(params.outDir), file.name), Buffer.from(file.base64, "base64"));
          written.push({ kind: file.kind, name: file.name, size: file.size });
        }
        return ok({ files: written, errors: result.errors }, { files: written });
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_export_step",
    description:
      "Export the PCB 3D model as STEP/OBJ directly to disk. Required for STEP because the file is larger than the 8MB CLI result limit.",
    parameters: Type.Object({
      sessionId: Type.String(),
      schematicName: Type.String(),
      outDir: Type.String(),
      fileName: Type.Optional(Type.String()),
      format: Type.Optional(Type.Union([Type.Literal("step"), Type.Literal("obj")]))
    }),
    label: "Export 3D STEP/OBJ",
    async execute(_id, params) {
      try {
        const format = params.format === "obj" ? "obj" : "step";
        const fileName = String(params.fileName ?? `board.${format}`);
        const outDir = String(params.outDir).replace(/\/+$/, "") + "/";
        const result = await invokeEditor<{ saved: boolean; size: number | null; path: string }>(
          String(params.sessionId),
          `
const schName = ${JSON.stringify(params.schematicName)};
const format = ${JSON.stringify(format)};
const outDir = ${JSON.stringify(outDir)};
const fileName = ${JSON.stringify(fileName)};
const boards = await eda.dmt_Board.getAllBoardsInfo();
const board = boards.find(b=>b.schematic?.name===schName) ?? boards[0];
const tab = await eda.dmt_EditorControl.openDocument(board.pcb.uuid);
if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
const f = await eda.pcb_ManufactureData.get3DFile('LubanRouter', format, ['Component Model'], 'Outfit', true);
if (!f) return { saved: false, size: null, path: outDir + fileName };
const saved = await eda.sys_FileSystem.saveFileToFileSystem(outDir, f, fileName);
return { saved, size: f.size, path: outDir + fileName };
`,
          900_000
        );
        return ok(result, { saved: result.saved, size: result.size });
      } catch (error) {
        return fail(String(error));
      }
    }
  });

  pi.registerTool({
    name: "board_3d_preview",
    label: "Open PCB 3D preview",
    description:
      "Open the PCB 3D preview tab and return the renderer engine info. On a visible editor window this is the exact scene the reviewer sees.",
    parameters: Type.Object({
      sessionId: Type.String(),
      projectUuid: Type.String(),
      schematicName: Type.String()
    }),
    async execute(_id, params) {
      try {
        const result = await invokeEditor<{ previewTab: string | null; engine: unknown; components: number }>(
          String(params.sessionId),
          `
const boards = await eda.dmt_Board.getAllBoardsInfo();
const board = boards.find(b=>b.schematic?.name===${JSON.stringify(params.schematicName)}) ?? boards[0];
const pcbTab = await eda.dmt_EditorControl.openDocument(board.pcb.uuid);
if (pcbTab) await eda.dmt_EditorControl.waitForDocumentReady(pcbTab);
let previewTab = null, previewError = null;
try {
  previewTab = await eda.dmt_EditorControl.openPcb3DPreview(pcbTab);
  if (previewTab) await eda.dmt_EditorControl.waitForDocumentReady(previewTab);
} catch (e) { previewError = String(e); }
await new Promise((res)=>setTimeout(res,4000));
const engine = previewTab ? await eda.pcb_3DPreview.getEngineInfo().catch((e)=>String(e)) : null;
const comps = await eda.pcb_PrimitiveComponent.getAll();
return { previewTab: previewTab ?? null, engine, previewError, components: comps.length };
`,
          240_000
        );
        return ok(result);
      } catch (error) {
        return fail(String(error));
      }
    }
  });
}
