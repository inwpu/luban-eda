import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

type RunStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "passed"
  | "failed"
  | "aborted";

interface Run {
  id: string;
  caseId: string;
  model: string;
  mode: "mock" | "live";
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  result?: "passed" | "failed" | "aborted";
}

interface RunEvent {
  seq: number;
  ts: string;
  runId: string;
  type: string;
  payload: Record<string, unknown>;
}

interface CaseInfo {
  id: string;
  title: string;
}

const VERIFY_LEVELS = ["V0", "V1", "V2", "V3", "V4", "V5"] as const;
const LEVEL_NAMES: Record<string, string> = {
  V0: "格式校验",
  V1: "ERC / DRC",
  V2: "网表 / BOM diff",
  V3: "手册电气不变量",
  V4: "SPICE（可选）",
  V5: "人工门禁"
};

export default function App() {
  const [runs, setRuns] = useState<Run[]>([]);
  const [cases, setCases] = useState<CaseInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [wsState, setWsState] = useState<"connecting" | "open" | "closed">("connecting");
  const [error, setError] = useState<string | undefined>();
  const selectedRef = useRef<string | undefined>(undefined);
  selectedRef.current = selectedId;

  const refreshRuns = useCallback(async () => {
    const res = await fetch("/api/runs");
    if (!res.ok) return;
    const data = (await res.json()) as Run[];
    setRuns(data);
    if (!selectedRef.current && data[0]) setSelectedId(data[0].id);
  }, []);

  const loadEvents = useCallback(async (runId: string) => {
    const res = await fetch(`/api/runs/${runId}/events`);
    if (!res.ok) return;
    setEvents((await res.json()) as RunEvent[]);
  }, []);

  useEffect(() => {
    void refreshRuns();
    void fetch("/api/cases")
      .then((r) => r.json())
      .then((data) => setCases(data as CaseInfo[]))
      .catch(() => undefined);
  }, [refreshRuns]);

  useEffect(() => {
    if (selectedId) void loadEvents(selectedId);
  }, [selectedId, loadEvents]);

  useEffect(() => {
    const proto = location.protocol === "https:" ? "wss" : "ws";
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    setWsState("connecting");
    ws.onopen = () => setWsState("open");
    ws.onclose = () => setWsState("closed");
    ws.onerror = () => setWsState("closed");
    ws.onmessage = (message) => {
      try {
        const record = JSON.parse(message.data as string) as {
          type: string;
          event?: RunEvent;
        };
        if (record.type !== "event" || !record.event) return;
        const event = record.event;
        if (event.runId === selectedRef.current) {
          setEvents((prev) => {
            if (prev.some((e) => e.seq === event.seq)) return prev;
            return [...prev, event].sort((a, b) => a.seq - b.seq);
          });
        }
        if (event.type === "run_started" || event.type === "run_finished") {
          void refreshRuns();
        }
      } catch {
        // ignore malformed frames
      }
    };
    return () => ws.close();
  }, [refreshRuns]);

  const selected = runs.find((r) => r.id === selectedId);
  const lastApproval = [...events]
    .reverse()
    .find((e) => e.type === "approval_required");
  const approvalPending =
    selected?.status === "waiting_approval" &&
    Boolean(lastApproval) &&
    !("decision" in (lastApproval?.payload ?? {}));

  const startRun = async (mode: "mock" | "live", autoApprove: boolean) => {
    setError(undefined);
    const caseId = cases[0]?.id ?? "case-01";
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ caseId, mode, autoApprove })
    });
    if (!res.ok) {
      setError(`启动失败：${res.status}`);
      return;
    }
    const run = (await res.json()) as Run;
    setSelectedId(run.id);
    setEvents([]);
    await refreshRuns();
  };

  const approve = async (decision: "approve" | "reject") => {
    if (!selected) return;
    await fetch(`/api/runs/${selected.id}/${decision}`, { method: "POST" });
    await refreshRuns();
  };

  const abort = async () => {
    if (!selected) return;
    await fetch(`/api/runs/${selected.id}/abort`, { method: "POST" });
    await refreshRuns();
  };

  const status = useMemo(() => buildStatus(events), [events]);
  const { nodes, edges } = useMemo(() => buildGraph(status), [status]);
  const assistantText = useMemo(
    () =>
      events
        .filter((e) => e.type === "assistant_text")
        .map((e) => String(e.payload.delta ?? ""))
        .join(""),
    [events]
  );

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">L</div>
          <div>
            <div className="brand-title">Luban EDA</div>
            <div className="brand-sub">验证门控的板级改版</div>
          </div>
        </div>

        <div className="actions">
          <button onClick={() => void startRun("mock", true)}>▶ 演示运行</button>
          <button className="ghost" onClick={() => void startRun("mock", false)}>
            演示（含审批）
          </button>
          <button className="ghost" onClick={() => void startRun("live", true)}>
            DeepSeek 冒烟
          </button>
        </div>
        {error && <div className="error">{error}</div>}

        <div className="section-label">Runs</div>
        <div className="run-list">
          {runs.length === 0 && <div className="empty">还没有运行记录</div>}
          {runs.map((run) => (
            <button
              key={run.id}
              className={`run-item ${run.id === selectedId ? "active" : ""}`}
              onClick={() => setSelectedId(run.id)}
            >
              <span className={`dot ${run.status}`} />
              <span className="run-case">{run.caseId}</span>
              <span className="run-mode">{run.mode}</span>
              <span className="run-status">{run.status}</span>
            </button>
          ))}
        </div>

        <div className="ws-state">
          <span className={`dot ${wsState === "open" ? "passed" : "aborted"}`} />
          WebSocket {wsState}
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div>
            <h1>{selected ? selected.caseId : "Luban"}</h1>
            <p>
              {selected
                ? `${selected.model} · ${selected.mode} · ${selected.status}`
                : "选择一个运行，或启动一次演示"}
            </p>
          </div>
          <div className="top-actions">
            {approvalPending && (
              <>
                <button onClick={() => void approve("approve")}>批准写入</button>
                <button className="danger" onClick={() => void approve("reject")}>
                  拒绝
                </button>
              </>
            )}
            {selected && ["running", "waiting_approval"].includes(selected.status) && (
              <button className="ghost" onClick={() => void abort()}>
                终止
              </button>
            )}
          </div>
        </header>

        <div className="grid">
          <section className="card graph-card">
            <div className="card-title">实时任务 DAG</div>
            <div className="graph">
              <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }}>
                <Background gap={18} size={1} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
          </section>

          <section className="card verify-card">
            <div className="card-title">验证阶梯</div>
            <div className="ladder">
              {VERIFY_LEVELS.map((level) => {
                const result = status.verify[level];
                return (
                  <div key={level} className={`ladder-row ${result ?? "idle"}`}>
                    <span className="ladder-level">{level}</span>
                    <span className="ladder-name">{LEVEL_NAMES[level]}</span>
                    <span className="ladder-status">{result ?? "待定"}</span>
                  </div>
                );
              })}
            </div>
            <div className="metrics">
              <Metric label="事件" value={String(events.length)} />
              <Metric label="patch" value={String(status.patches)} />
              <Metric label="工具调用" value={String(status.toolCalls)} />
              <Metric label="错误" value={String(status.errors)} />
            </div>
          </section>

          <section className="card events-card">
            <div className="card-title">实时事件</div>
            <div className="events">
              {events.length === 0 && <div className="empty">等待事件…</div>}
              {events.map((event) => (
                <div key={`${event.runId}-${event.seq}`} className={`event ${event.type}`}>
                  <span className="event-seq">#{event.seq}</span>
                  <span className="event-type">{event.type}</span>
                  <span className="event-payload">{summarize(event)}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card text-card">
            <div className="card-title">Agent 输出</div>
            <pre className="assistant">{assistantText || "（DeepSeek 冒烟运行时会在这里显示文本输出）"}</pre>
          </section>
        </div>
      </main>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="metric">
      <div className="metric-value">{value}</div>
      <div className="metric-label">{label}</div>
    </div>
  );
}

function summarize(event: RunEvent): string {
  const payload = event.payload;
  if (event.type === "tool_call") {
    const phase = payload.phase ?? "";
    const name = payload.toolName ?? "";
    if (phase === "start") return `→ ${name}`;
    if (phase === "end") return `← ${name} ${payload.isError ? "ERROR" : "ok"}`;
    return `${name}`;
  }
  if (event.type === "verification_result") {
    return `${payload.level} ${payload.name ?? ""} ${payload.status ?? ""}`;
  }
  if (event.type === "patch_proposed" || event.type === "patch_applied") {
    const patch = payload.patch as Record<string, unknown> | undefined;
    return patch ? `${patch.op} ${patch.target}` : "";
  }
  if (event.type === "plan_created") {
    const contract = payload.contract as Record<string, unknown> | undefined;
    return contract ? String(contract.change_id ?? "") : "";
  }
  if (event.type === "eda_operation") {
    return `${payload.action ?? ""} ${payload.project ?? ""}`;
  }
  const text = JSON.stringify(payload);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

interface Status {
  plan: boolean;
  eda: boolean;
  patch: boolean;
  report: boolean;
  patches: number;
  toolCalls: number;
  errors: number;
  verify: Record<string, "passed" | "failed" | "skipped" | undefined>;
}

function buildStatus(events: RunEvent[]): Status {
  const status: Status = {
    plan: false,
    eda: false,
    patch: false,
    report: false,
    patches: 0,
    toolCalls: 0,
    errors: 0,
    verify: {}
  };
  for (const event of events) {
    if (event.type === "plan_created") status.plan = true;
    if (event.type === "tool_call" || event.type === "eda_operation") status.eda = true;
    if (event.type === "patch_applied") {
      status.patch = true;
      status.patches += 1;
    }
    if (event.type === "tool_call" && event.payload.phase === "start") status.toolCalls += 1;
    if (event.type === "error" || (event.type === "tool_call" && event.payload.isError)) {
      status.errors += 1;
    }
    if (event.type === "verification_result") {
      const level = String(event.payload.level ?? "");
      const result = event.payload.status;
      if (level && (result === "passed" || result === "failed" || result === "skipped")) {
        status.verify[level] = result;
      }
    }
    if (event.type === "run_finished") status.report = true;
  }
  return status;
}

function buildGraph(status: Status): { nodes: Node[]; edges: Edge[] } {
  const defs: Array<{ id: string; label: string; done: boolean; active?: boolean }> = [
    { id: "start", label: "需求 / 契约", done: status.plan },
    { id: "eda", label: "EDA 会话与读取", done: status.eda },
    { id: "patch", label: "增量 patch", done: status.patch },
    {
      id: "verify",
      label: "V0–V3 验证",
      done: Object.values(status.verify).some((v) => v === "passed")
    },
    { id: "report", label: "ECO / 证据", done: status.report }
  ];
  const nodes: Node[] = defs.map((d, index) => ({
    id: d.id,
    position: { x: index * 210, y: index % 2 === 0 ? 0 : 46 },
    data: { label: d.label },
    style: {
      width: 160,
      borderRadius: 14,
      border: `1px solid ${d.done ? "#34d399" : "#334155"}`,
      background: d.done ? "rgba(52,211,153,.12)" : "rgba(15,23,42,.9)",
      color: "#e5e7eb",
      fontSize: 13,
      padding: 10,
      boxShadow: d.done ? "0 0 24px rgba(52,211,153,.16)" : "none"
    }
  }));
  const edges: Edge[] = defs.slice(1).map((d, index) => ({
    id: `e-${index}`,
    source: defs[index].id,
    target: d.id,
    animated: d.done,
    style: { stroke: d.done ? "#34d399" : "#475569" }
  }));
  return { nodes, edges };
}
