/**
 * MCP server exposing Luban's EDA and ECO verification tools to agent hosts
 * (Claude Code, Codex, Trae, and any other MCP client).
 *
 * The server is model-agnostic: the host supplies the model. Tools only touch
 * the local editor CLI and the project folders the caller names explicitly.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { cp, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";
import { LcedaCli } from "@luban/eda";
import { verifyEco, type NetlistFile } from "../../../packages/pi-luban/extensions/verify.ts";
import { config } from "./config.ts";

const netlistSchema = z.object({
  components: z.record(z.unknown()).optional()
});

const exportKinds = {
  netlist: "netlist.json",
  bom: "bom.xlsx",
  png: "schematic.png"
} as const;

const server = new McpServer({ name: "luban-eda", version: "0.1.0" });

server.registerTool(
  "luban_list_cases",
  {
    title: "List verification cases",
    description:
      "List the verified local cases shipped with Luban (component/net/DRC counts, PCB availability).",
    inputSchema: {}
  },
  async () => {
    const root = config.fixturesDir;
    const entries = await readdir(root, { withFileTypes: true });
    const cases = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      try {
        const summary = JSON.parse(
          await readFile(join(root, entry.name, "summary.json"), "utf8")
        ) as Record<string, unknown>;
        const pcb = (summary.pcb ?? {}) as Record<string, unknown>;
        cases.push({
          id: entry.name,
          title: summary.title,
          components: summary.componentCount,
          nets: summary.netCount,
          pcb: pcb.routed ? { tracks: pcb.tracks, vias: pcb.vias, drc: pcb.drc } : null
        });
      } catch {
        // Not a case folder.
      }
    }
    return {
      content: [{ type: "text", text: JSON.stringify(cases.sort((a, b) => a.id.localeCompare(b.id)), null, 2) }]
    };
  }
);

server.registerTool(
  "luban_verify_eco",
  {
    title: "Verify an ECO netlist",
    description:
      "Run the V0-V3 checks on a before/after netlist pair: component count, locked components, allowed nets, and optional pin-level expectations.",
    inputSchema: {
      before: netlistSchema,
      after: netlistSchema,
      drc: z.array(z.object({ type: z.string().optional() })).default([]),
      expectedComponentCount: z.number().int().nonnegative(),
      expectedNets: z.array(z.string()),
      allowedChangedNets: z.array(z.string()),
      lockedComponents: z.array(z.string()),
      expectedNetPins: z.record(z.array(z.string())).optional()
    }
  },
  async (args) => {
    const result = verifyEco({
      ...args,
      before: args.before as NetlistFile,
      after: args.after as NetlistFile
    });
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
      isError: !result.passed
    };
  }
);

server.registerTool(
  "luban_open_project",
  {
    title: "Open a project headlessly",
    description:
      "Open a .eprj3 project in the local JLCEDA Pro editor and return its session id and boards.",
    inputSchema: { projectPath: z.string().describe("Absolute path to the .eprj3 manifest") }
  },
  async ({ projectPath }) => {
    try {
      const cli = await LcedaCli.create({ timeoutMs: 120_000 });
      const opened = await cli.open(resolve(projectPath), true);
      if (!opened.ok) {
        return { content: [{ type: "text", text: JSON.stringify(opened.error) }], isError: true };
      }
      const sessionId = opened.value.sessionId;
      const info = await cli.invoke(
        sessionId,
        `
await new Promise((res)=>setTimeout(res,4000));
await eda.dmt_Project.waitForReady().catch(()=>false);
const boards = (await eda.dmt_Board.getAllBoardsInfo()) ?? [];
return boards.map((b)=>({ name: b.name, schematic: b.schematic?.name, pcb: b.pcb?.name }));
`
      );
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              { sessionId, projectPath: opened.value.path, info: info.ok ? info.value : info.error },
              null,
              2
            )
          }
        ]
      };
    } catch (error) {
      const detail = error as { message?: string; stderr?: string; stdout?: string };
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              error: detail.message,
              stderr: detail.stderr?.slice(-1500),
              stdout: detail.stdout?.slice(-1500)
            })
          }
        ],
        isError: true
      };
    }
  }
);

server.registerTool(
  "luban_export",
  {
    title: "Export project artifacts",
    description:
      "Export the netlist, BOM, schematic PNG or design-rule check for an open session into workspace/mcp-export.",
    inputSchema: {
      sessionId: z.string(),
      kind: z.enum(["netlist", "bom", "png", "drc"])
    }
  },
  async ({ sessionId, kind }) => {
    const cli = await LcedaCli.create({ timeoutMs: 180_000 });
    const stub = `
const toB64 = async (f) => {
  if (!f) return null;
  const b64 = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.readAsDataURL(f);
  });
  return { name: f.name, size: f.size, base64: b64 };
};
await eda.dmt_Project.waitForReady().catch(()=>false);
const boards = (await eda.dmt_Board.getAllBoardsInfo()) ?? [];
const sch = boards[0]?.schematic;
if (sch?.page?.[0]) {
  const tab = await eda.dmt_EditorControl.openDocument(sch.page[0].uuid);
  if (tab) await eda.dmt_EditorControl.waitForDocumentReady(tab);
}
await new Promise((res)=>setTimeout(res,1500));
`;
    const outDir = join(config.repoRoot, "workspace", "mcp-export");
    await mkdir(outDir, { recursive: true });
    if (kind === "drc") {
      const result = await cli.invoke(sessionId, `${stub}\nreturn await eda.sch_Drc.check(true, false, true);`);
      return { content: [{ type: "text", text: JSON.stringify(result) }] };
    }
    const code =
      kind === "netlist"
        ? `${stub}\nreturn toB64(await eda.sch_ManufactureData.getNetlistFile());`
        : kind === "bom"
          ? `${stub}\nreturn toB64(await eda.sch_ManufactureData.getBomFile());`
          : `${stub}\nreturn toB64(await eda.sch_ManufactureData.getPngFile('mcp.png', { width: 1600 }));`;
    const result = await cli.invoke<{ base64?: string; size?: number }>(sessionId, code, undefined, 180_000);
    if (!result.ok || !result.value?.base64) {
      return {
        content: [{ type: "text", text: JSON.stringify(result.ok ? { exported: false } : result.error) }],
        isError: true
      };
    }
    const file = join(outDir, exportKinds[kind]);
    await writeFile(file, Buffer.from(result.value.base64, "base64"));
    return {
      content: [{ type: "text", text: JSON.stringify({ exported: true, kind, file, bytes: result.value.size }) }]
    };
  }
);

server.registerTool(
  "luban_snapshot",
  {
    title: "Snapshot a project",
    description: "Copy a project folder before an ECO writes anything. Returns the snapshot path.",
    inputSchema: {
      projectPath: z.string(),
      label: z.string().optional()
    }
  },
  async ({ projectPath, label }) => {
    const project = resolve(projectPath);
    const root = join(config.repoRoot, "workspace", "snapshots");
    const dest = join(root, `${label ?? "snapshot"}-${Date.now()}`);
    await mkdir(root, { recursive: true });
    await cp(dirname(project), dest, { recursive: true });
    return { content: [{ type: "text", text: JSON.stringify({ snapshotPath: dest, projectPath: project }) }] };
  }
);

server.registerTool(
  "luban_rollback",
  {
    title: "Roll back a project",
    description: "Restore a project folder from a snapshot; close the editor session first.",
    inputSchema: {
      snapshotPath: z.string(),
      projectPath: z.string()
    }
  },
  async ({ snapshotPath, projectPath }) => {
    const projectDir = dirname(resolve(projectPath));
    const snapshot = resolve(snapshotPath);
    const info = await stat(snapshot).catch(() => undefined);
    if (!info?.isDirectory()) {
      return { content: [{ type: "text", text: `snapshot not found: ${snapshot}` }], isError: true };
    }
    await rm(projectDir, { recursive: true, force: true });
    await cp(snapshot, projectDir, { recursive: true });
    return { content: [{ type: "text", text: JSON.stringify({ restored: projectDir, from: snapshot }) }] };
  }
);

export async function startMcpServer(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("luban-eda MCP server ready on stdio");
}
