import Fastify from "fastify";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import cookie from "@fastify/cookie";
import { existsSync } from "node:fs";
import { readFile, readdir, stat } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { config } from "./config.ts";
import { EventBus } from "./events.ts";
import { ModelConfigStore } from "./model-config.ts";
import { RunManager } from "./runner.ts";
import { Store } from "./store.ts";

const store = new Store(join(config.dataDir, "luban.sqlite"));
const bus = new EventBus();
const runs = new RunManager(store, bus);
const modelConfigs = new ModelConfigStore();

const app = Fastify({ logger: false });
await app.register(cookie);
await app.register(websocket);

app.addHook("onRequest", async (request, reply) => {
  const existing = request.cookies.luban_sid;
  const sid = existing && /^[a-zA-Z0-9-]+$/.test(existing) ? existing : randomUUID();
  if (!existing) {
    reply.setCookie("luban_sid", sid, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24
    });
  }
  (request as unknown as { lubanSid: string }).lubanSid = sid;
});

function sidOf(request: { cookies?: Record<string, string | undefined>; lubanSid?: string }): string {
  return (
    (request as unknown as { lubanSid: string }).lubanSid ??
    request.cookies?.luban_sid ??
    "anonymous"
  );
}

function safeCaseId(id: string): string | undefined {
  return /^[a-zA-Z0-9._-]+$/.test(id) ? id : undefined;
}

async function caseList(): Promise<
  Array<{
    id: string;
    title: string;
    componentCount: number;
    netCount: number;
    drcError: number;
    drcWarning: number;
    hasPreview: boolean;
  }>
> {
  try {
    const entries = await readdir(config.fixturesDir, { withFileTypes: true });
    const result = [];
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const id = entry.name;
      const dir = join(config.fixturesDir, id);
      let summary: Record<string, unknown> | undefined;
      try {
        summary = JSON.parse(await readFile(join(dir, "summary.json"), "utf8"));
      } catch {
        summary = undefined;
      }
      const drc = (summary?.drc ?? {}) as { error?: number; warning?: number };
      let hasPreview = false;
      try {
        hasPreview = (await stat(join(dir, "preview.png"))).isFile();
      } catch {
        hasPreview = false;
      }
      result.push({
        id,
        title: String(summary?.title ?? id),
        componentCount: Number(summary?.componentCount ?? 0),
        netCount: Number(summary?.netCount ?? 0),
        drcError: Number(drc.error ?? 0),
        drcWarning: Number(drc.warning ?? 0),
        hasPreview
      });
    }
    return result.sort((a, b) => a.id.localeCompare(b.id));
  } catch {
    return [];
  }
}

app.get("/api/health", async () => ({
  ok: true,
  name: "luban-eda",
  version: "0.1.0",
  time: new Date().toISOString()
}));

app.get("/api/config", async () => ({
  piProvider: config.piProvider,
  piModel: config.piModel,
  piExtension: config.piExtension,
  piSkill: config.piSkill,
  hasDeepSeekKey: Boolean(process.env.DEEPSEEK_API_KEY)
}));

app.get("/api/cases", async () => caseList());

app.get<{ Params: { id: string } }>("/api/cases/:id/summary", async (request, reply) => {
  const id = safeCaseId(request.params.id);
  if (!id) return reply.code(400).send({ error: "invalid case id" });
  try {
    const data = await readFile(join(config.fixturesDir, id, "summary.json"), "utf8");
    return reply.type("application/json").send(data);
  } catch {
    return reply.code(404).send({ error: "summary not found" });
  }
});

app.get<{ Params: { id: string } }>("/api/cases/:id/drc", async (request, reply) => {
  const id = safeCaseId(request.params.id);
  if (!id) return reply.code(400).send({ error: "invalid case id" });
  try {
    const data = await readFile(join(config.fixturesDir, id, "drc.json"), "utf8");
    return reply.type("application/json").send(data);
  } catch {
    return reply.code(404).send({ error: "drc not found" });
  }
});

app.get<{ Params: { id: string } }>("/api/cases/:id/preview", async (request, reply) => {
  const id = safeCaseId(request.params.id);
  if (!id) return reply.code(400).send({ error: "invalid case id" });
  try {
    const data = await readFile(join(config.fixturesDir, id, "preview.png"));
    return reply.type("image/png").send(data);
  } catch {
    return reply.code(404).send({ error: "preview not found" });
  }
});

app.get<{ Params: { id: string } }>("/api/cases/:id/netlist", async (request, reply) => {
  const id = safeCaseId(request.params.id);
  if (!id) return reply.code(400).send({ error: "invalid case id" });
  try {
    const data = await readFile(join(config.fixturesDir, id, "netlist.json"));
    return reply.type("application/json").send(data);
  } catch {
    return reply.code(404).send({ error: "netlist not found" });
  }
});

app.get("/api/model-config", async (request) => modelConfigs.masked(sidOf(request)));

app.post<{
  Body: {
    provider?: string;
    model?: string;
    apiKey?: string;
    baseUrl?: string;
  };
}>("/api/model-config", async (request, reply) => {
  const body = request.body ?? {};
  const provider = String(body.provider ?? "").trim();
  const model = String(body.model ?? "").trim();
  const apiKey = String(body.apiKey ?? "").trim();
  const baseUrl = body.baseUrl ? String(body.baseUrl).trim() : undefined;
  if (!provider || !model || !apiKey) {
    return reply.code(400).send({ error: "provider, model and apiKey are required" });
  }
  modelConfigs.set(sidOf(request), { provider, model, apiKey, baseUrl });
  return modelConfigs.masked(sidOf(request));
});

app.delete("/api/model-config", async (request) => {
  modelConfigs.delete(sidOf(request));
  return modelConfigs.masked(sidOf(request));
});

app.get("/api/runs", async () => store.listRuns());

app.post<{
  Body: {
    caseId?: string;
    mode?: "mock" | "live";
    prompt?: string;
    autoApprove?: boolean;
    requireApproval?: boolean;
  };
}>("/api/runs", async (request, reply) => {
  const body = request.body ?? {};
  const caseId = body.caseId ?? "case-01";
  const mode = body.mode === "live" ? "live" : "mock";
  const run = runs.start({
    caseId,
    mode,
    prompt: body.prompt,
    autoApprove: Boolean(body.autoApprove),
    requireApproval: Boolean(body.requireApproval),
    modelConfig: mode === "live" ? modelConfigs.get(sidOf(request)) : undefined
  });
  return reply.code(201).send(run);
});

app.get<{ Params: { id: string } }>("/api/runs/:id", async (request, reply) => {
  const run = store.getRun(request.params.id);
  if (!run) return reply.code(404).send({ error: "run not found" });
  return run;
});

app.get<{ Params: { id: string }; Querystring: { after?: string } }>(
  "/api/runs/:id/events",
  async (request) => {
    const after = Number(request.query.after ?? -1);
    return store.getEvents(request.params.id, Number.isFinite(after) ? after : -1);
  }
);

app.get<{ Params: { id: string } }>("/api/runs/:id/artifacts", async (request) => {
  return store.listArtifacts(request.params.id);
});

app.post<{ Params: { id: string } }>("/api/runs/:id/approve", async (request) => {
  runs.approve(request.params.id);
  return { ok: true };
});

app.post<{ Params: { id: string } }>("/api/runs/:id/reject", async (request) => {
  runs.reject(request.params.id);
  return { ok: true };
});

app.post<{ Params: { id: string } }>("/api/runs/:id/abort", async (request) => {
  runs.abort(request.params.id);
  return { ok: true };
});

app.get("/ws", { websocket: true }, (socket) => {
  const unsubscribe = bus.subscribeAll((event) => {
    if (socket.readyState === 1) socket.send(JSON.stringify({ type: "event", event }));
  });
  socket.send(JSON.stringify({ type: "hello", time: new Date().toISOString() }));
  socket.on("close", unsubscribe);
});

if (existsSync(config.webDist)) {
  await app.register(fastifyStatic, { root: config.webDist, prefix: "/" });
  app.setNotFoundHandler((request, reply) => {
    if (request.url.startsWith("/api") || request.url.startsWith("/ws")) {
      return reply.code(404).send({ error: "not found" });
    }
    return reply.sendFile("index.html");
  });
} else {
  app.get("/", async (_request, reply) => {
    reply.type("text/html").send(
      `<!doctype html><html><head><meta charset="utf-8"><title>Luban</title></head>
       <body style="font-family:ui-sans-serif,system-ui;background:#0b1020;color:#e5e7eb;padding:40px">
       <h1>Luban EDA</h1>
       <p>The web app is not built yet. Run <code>npm run build:web</code>.</p>
       <p>API: <a style="color:#7dd3fc" href="/api/runs">/api/runs</a></p>
       </body></html>`
    );
  });
}

try {
  await app.listen({ port: config.port, host: config.host });
  console.log(`Luban server: http://${config.host}:${config.port}`);
} catch (error) {
  console.error(error);
  process.exit(1);
}
