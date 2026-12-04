import Fastify from "fastify";
import websocket from "@fastify/websocket";
import fastifyStatic from "@fastify/static";
import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { config } from "./config.ts";
import { EventBus } from "./events.ts";
import { RunManager } from "./runner.ts";
import { Store } from "./store.ts";

const store = new Store(join(config.dataDir, "luban.sqlite"));
const bus = new EventBus();
const runs = new RunManager(store, bus);

const app = Fastify({ logger: false });

await app.register(websocket);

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

app.get("/api/cases", async () => {
  try {
    const entries = await readdir(config.fixturesDir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => ({ id: e.name, title: e.name, path: join(config.fixturesDir, e.name) }));
  } catch {
    return [];
  }
});

app.get("/api/runs", async () => store.listRuns());

app.post<{
  Body: { caseId?: string; mode?: "mock" | "live"; prompt?: string; autoApprove?: boolean };
}>("/api/runs", async (request, reply) => {
  const body = request.body ?? {};
  const caseId = body.caseId ?? "case-01";
  const mode = body.mode === "live" ? "live" : "mock";
  const run = runs.start({
    caseId,
    mode,
    prompt: body.prompt,
    autoApprove: Boolean(body.autoApprove)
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
