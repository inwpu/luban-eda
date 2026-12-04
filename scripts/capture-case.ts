/**
 * Capture a real JLCEDA Pro project into a fixture:
 * - netlist.json
 * - bom.xlsx
 * - schematic.png
 * - drc.json
 * - summary.json (components/nets/DRC counts for the web console)
 *
 * Usage:
 *   npx tsx scripts/capture-case.ts --project /path/to/board.eprj2 --out fixtures/case-x --title "Board title"
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { LcedaCli } from "../packages/eda/src/index.ts";

function arg(name: string, fallback?: string): string {
  const index = process.argv.indexOf(`--${name}`);
  if (index >= 0 && process.argv[index + 1]) return process.argv[index + 1];
  if (fallback !== undefined) return fallback;
  throw new Error(`missing --${name}`);
}

const projectPath = resolve(arg("project"));
const outDir = resolve(arg("out"));
const title = arg("title", "JLCEDA Pro project");
const boardFilter = arg("board", "");

const cli = await LcedaCli.create({ timeoutMs: 300_000 });
const opened = await cli.open(projectPath, true);
if (!opened.ok) throw new Error(JSON.stringify(opened));
const sid = opened.value.sessionId;
console.log("session", sid);

try {
  const project = await cli.invoke<Record<string, any>>(
    sid,
    `await new Promise((r) => setTimeout(r, 8000));
     await eda.dmt_Project.waitForReady().catch(() => false);
     return await eda.dmt_Project.getCurrentProjectInfo();`,
    undefined,
    120_000
  );
  if (!project.ok) throw new Error(JSON.stringify(project));
  const info = project.value;
  const boards = (info.data ?? []).filter((d: any) => d.itemType === "Board");
  const board = boardFilter
    ? boards.find((b: any) => b.name === boardFilter)
    : boards.find((b: any) => b.schematic?.page?.length);
  if (!board?.schematic?.page?.[0]) throw new Error("no board with schematic");
  const page = board.schematic.page[0];
  console.log("project", info.friendlyName, "board", board.name, "page", page.name);

  await cli.invoke(
    sid,
    `const tab = await eda.dmt_EditorControl.openDocument(${JSON.stringify(page.uuid)});
     if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
     await eda.sch_Document.waitForAllDocsConsistent({ timeoutMs: 60000 }).catch(() => false);
     return true;`,
    undefined,
    120_000
  );

  const exported = await cli.invoke<Record<string, any>>(
    sid,
    `const toB64 = async (f) => {
       if (!f) return null;
       const b64 = await new Promise((resolve) => {
         const r = new FileReader();
         r.onload = () => resolve(String(r.result).split(',')[1] || '');
         r.readAsDataURL(f);
       });
       return { name: f.name, size: f.size, base64: b64 };
     };
     const netlist = await toB64(await eda.sch_ManufactureData.getNetlistFile());
     const bom = await toB64(await eda.sch_ManufactureData.getBomFile());
     const png = await toB64(await eda.sch_ManufactureData.getPngFile('schematic.png', { width: 1600 }));
     const drc = await eda.sch_Drc.check(true, false, true).catch((e) => ({ error: String(e) }));
     return { netlist, bom, png, drc };`,
    undefined,
    240_000
  );
  if (!exported.ok) throw new Error(JSON.stringify(exported));
  const value = exported.value as any;
  await mkdir(outDir, { recursive: true });

  const netlistBuffer = Buffer.from(value.netlist.base64, "base64");
  const netlist = JSON.parse(netlistBuffer.toString("utf8"));
  await writeFile(join(outDir, "netlist.json"), netlistBuffer);
  await writeFile(join(outDir, "bom.xlsx"), Buffer.from(value.bom.base64, "base64"));
  await writeFile(join(outDir, "preview.png"), Buffer.from(value.png.base64, "base64"));

  const components = Object.values(netlist.components ?? {}).map((c: any) => {
    const props = c.props ?? {};
    const pins = Object.values(c.pinInfoMap ?? {}).map((p: any) => ({
      pin: String(p.number ?? p.name ?? ""),
      name: String(p.name ?? ""),
      net: String(p.net ?? "")
    }));
    return {
      designator: String(props.Designator ?? ""),
      device: String(props.DeviceName ?? props["Manufacturer Part"] ?? ""),
      value: String(props.Value ?? props["LCSC Part Name"] ?? ""),
      manufacturer: String(props.Manufacturer ?? ""),
      manufacturerPart: String(props["Manufacturer Part"] ?? ""),
      supplierPart: String(props["Supplier Part"] ?? ""),
      pins
    };
  });
  const nets: Record<string, string[]> = {};
  for (const c of components) {
    for (const p of c.pins) {
      if (!p.net) continue;
      (nets[p.net] ??= []).push(`${c.designator}.${p.pin}`);
    }
  }
  const drcItems = Array.isArray(value.drc) ? value.drc : [];
  const drc = {
    error: drcItems.filter((d: any) => d.type === "error" || d.type === "fatalError").length,
    warning: drcItems.filter((d: any) => d.type === "warn").length,
    items: drcItems.map((d: any) => ({
      type: d.type,
      rule: d.rule,
      primitives: (d.primitives ?? []).map((p: any) => p.name ?? p.primitiveId).slice(0, 12)
    }))
  };
  const summary = {
    id: outDir.split("/").pop(),
    title,
    project: info.friendlyName,
    board: board.name,
    schematic: board.schematic.name,
    page: page.name,
    componentCount: components.length,
    netCount: Object.keys(nets).length,
    components,
    nets,
    drc
  };
  await writeFile(join(outDir, "drc.json"), JSON.stringify(drc, null, 2));
  await writeFile(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));
  console.log(
    `captured ${summary.componentCount} components, ${summary.netCount} nets, ` +
      `DRC errors=${drc.error} warnings=${drc.warning} -> ${outDir}`
  );
} finally {
  await cli.close(sid).catch(() => undefined);
}
