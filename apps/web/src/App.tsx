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
  componentCount: number;
  netCount: number;
  drcError: number;
  drcWarning: number;
  hasPreview: boolean;
}

interface SummaryComponent {
  designator: string;
  device: string;
  value?: string;
  manufacturer?: string;
  manufacturerPart?: string;
  supplierPart?: string;
  pins: Array<{ pin: string; name?: string; net: string }>;
  locked?: boolean;
  changed?: string;
}

interface SummaryChange {
  op: string;
  target: string;
  before?: string;
  after?: string;
  reason?: string;
}

interface Summary {
  id: string;
  title: string;
  project: string;
  board: string;
  schematic: string;
  page: string;
  componentCount: number;
  netCount: number;
  components: SummaryComponent[];
  nets: Record<string, string[]>;
  drc: {
    error: number;
    warning: number;
    items: Array<{ type: string; rule: string; primitives: string[] }>;
  };
  changes?: SummaryChange[];
  locked?: { nets?: string[]; components?: string[] };
  verification?: Array<{ level: string; status: string; detail: string }>;
}

interface ModelConfigState {
  configured: boolean;
  provider?: string;
  model?: string;
  baseUrl?: string;
  keyHint?: string;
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
  const [selectedCaseId, setSelectedCaseId] = useState<string>("case-official");
  const [summary, setSummary] = useState<Summary | undefined>();
  const [selectedId, setSelectedId] = useState<string | undefined>();
  const [events, setEvents] = useState<RunEvent[]>([]);
  const [wsState, setWsState] = useState<"connecting" | "open" | "closed">("connecting");
  const [error, setError] = useState<string | undefined>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [modelConfig, setModelConfig] = useState<ModelConfigState>({ configured: false });
  const selectedRef = useRef<string | undefined>(undefined);
  selectedRef.current = selectedId;

  const refreshRuns = useCallback(async () => {
    const res = await fetch("/api/runs");
    if (!res.ok) return;
    const data = (await res.json()) as Run[];
    setRuns(data);
    if (!selectedRef.current && data[0]) {
      setSelectedId(data[0].id);
      setSelectedCaseId(data[0].caseId);
    }
  }, []);

  const refreshCases = useCallback(async () => {
    const res = await fetch("/api/cases");
    if (!res.ok) return;
    const data = (await res.json()) as CaseInfo[];
    setCases(data);
    if (data.length > 0 && !data.some((c) => c.id === selectedCaseId)) {
      setSelectedCaseId(data[0].id);
    }
  }, [selectedCaseId]);

  const refreshModelConfig = useCallback(async () => {
    const res = await fetch("/api/model-config");
    if (!res.ok) return;
    setModelConfig((await res.json()) as ModelConfigState);
  }, []);

  useEffect(() => {
    void refreshRuns();
    void refreshCases();
    void refreshModelConfig();
  }, [refreshRuns, refreshCases, refreshModelConfig]);

  useEffect(() => {
    if (!selectedCaseId) return;
    setSummary(undefined);
    void fetch(`/api/cases/${selectedCaseId}/summary`)
      .then((res) => (res.ok ? res.json() : undefined))
      .then((data) => setSummary(data as Summary | undefined))
      .catch(() => undefined);
  }, [selectedCaseId]);

  useEffect(() => {
    if (selectedId) void loadEvents(selectedId);
  }, [selectedId]);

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
        if (
          event.type === "run_started" ||
          event.type === "run_finished" ||
          event.type === "approval_required" ||
          event.type === "plan_created"
        ) {
          void refreshRuns();
        }
      } catch {
        // ignore malformed frames
      }
    };
    return () => ws.close();
  }, [refreshRuns]);

  const loadEvents = useCallback(async (runId: string) => {
    const res = await fetch(`/api/runs/${runId}/events`);
    if (!res.ok) return;
    setEvents((await res.json()) as RunEvent[]);
  }, []);

  const selected = runs.find((r) => r.id === selectedId);
  const lastApproval = [...events].reverse().find((e) => e.type === "approval_required");
  const approvalPending =
    Boolean(lastApproval) &&
    !("decision" in (lastApproval?.payload ?? {})) &&
    !["passed", "failed", "aborted"].includes(selected?.status ?? "");
  const contract = lastApproval?.payload?.contract as Record<string, unknown> | undefined;

  const startRun = async (mode: "mock" | "live", requireApproval: boolean) => {
    setError(undefined);
    if (mode === "live" && !modelConfig.configured) {
      setSettingsOpen(true);
      setError("先填写你自己的模型 Key，再运行实时任务。");
      return;
    }
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        caseId: selectedCaseId,
        mode,
        requireApproval,
        autoApprove: !requireApproval
      })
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

  const decision = async (kind: "approve" | "reject") => {
    if (!selected) return;
    await fetch(`/api/runs/${selected.id}/${kind}`, { method: "POST" });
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
          <button onClick={() => void startRun("mock", false)}>▶ 演示运行</button>
          <button className="ghost" onClick={() => void startRun("mock", true)}>
            演示（含审批）
          </button>
          <button className="accent" onClick={() => void startRun("live", true)}>
            用我的 Key 运行
          </button>
          <button className="ghost" onClick={() => setSettingsOpen(true)}>
            模型设置 {modelConfig.configured ? `✓ ${modelConfig.provider}` : ""}
          </button>
        </div>
        {error && <div className="error">{error}</div>}

        <div className="section-label">案例</div>
        <div className="case-list">
          {cases.map((item) => (
            <button
              key={item.id}
              className={`case-item ${item.id === selectedCaseId ? "active" : ""}`}
              onClick={() => setSelectedCaseId(item.id)}
            >
              <span>{item.title}</span>
              <small>
                {item.componentCount} 器件 · {item.netCount} 网络
              </small>
            </button>
          ))}
          {cases.length === 0 && <div className="empty">还没有采集到工程</div>}
        </div>

        <div className="section-label">Runs</div>
        <div className="run-list">
          {runs.length === 0 && <div className="empty">还没有运行记录</div>}
          {runs.map((run) => (
            <button
              key={run.id}
              className={`run-item ${run.id === selectedId ? "active" : ""}`}
              onClick={() => {
                setSelectedId(run.id);
                if (cases.some((c) => c.id === run.caseId)) setSelectedCaseId(run.caseId);
              }}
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
            <h1>{selected ? selected.caseId : summary?.title ?? "Luban"}</h1>
            <p>
              {selected
                ? `${selected.model} · ${selected.mode} · ${selected.status}`
                : summary
                  ? `${summary.project} / ${summary.board} / ${summary.schematic}`
                  : "选择一个案例，或启动一次演示"}
            </p>
          </div>
          <div className="top-actions">
            {approvalPending && (
              <>
                <button onClick={() => void decision("approve")}>批准执行</button>
                <button className="danger" onClick={() => void decision("reject")}>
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

        {approvalPending && contract && (
          <div className="contract-banner">
            <div>
              <strong>待审批：{String(contract.change_id ?? "ECO")}</strong>
              <span>
                {" "}
                {String((contract.request as Record<string, unknown>)?.description ?? "")}
              </span>
            </div>
            <div className="contract-facts">
              <span>锁定网络 {((contract.locked as Record<string, unknown>)?.nets as string[] ?? []).length}</span>
              <span>锁定器件 {((contract.locked as Record<string, unknown>)?.components as string[] ?? []).length}</span>
              <span>允许变更 {((contract.allowed_changes as unknown[]) ?? []).length}</span>
            </div>
            <div className="contract-actions">
              <button onClick={() => void decision("approve")}>批准并写入</button>
              <button className="ghost" onClick={() => void decision("reject")}>
                拒绝
              </button>
            </div>
          </div>
        )}

        <div className="grid">
          <ProjectPanel
            summary={summary}
            caseId={selectedCaseId}
            events={events}
            onOpenSettings={() => setSettingsOpen(true)}
            modelConfigured={modelConfig.configured}
            onRun={() => void startRun("live", true)}
          />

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
                const result = status.verify[level] ?? summaryResult(summary, level);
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
            <pre className="assistant">{assistantText || "（实时运行时会在这里显示模型输出）"}</pre>
          </section>
        </div>
      </main>

      {settingsOpen && (
        <SettingsModal
          initial={modelConfig}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next) => {
            setModelConfig(next);
            setSettingsOpen(false);
          }}
        />
      )}
    </div>
  );
}

function ProjectPanel({
  summary,
  caseId,
  events,
  onOpenSettings,
  modelConfigured,
  onRun
}: {
  summary: Summary | undefined;
  caseId: string;
  events: RunEvent[];
  onOpenSettings: () => void;
  modelConfigured: boolean;
  onRun: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const [imageOk, setImageOk] = useState(true);
  const components = summary?.components ?? [];
  const visible = showAll ? components : components.slice(0, 12);
  const changes = summary?.changes ?? [];
  const netEntries = Object.entries(summary?.nets ?? {});

  return (
    <section className="card project-card">
      <div className="project-head">
        <div>
          <div className="card-title">工程效果</div>
          <div className="project-title">{summary?.title ?? "等待工程数据…"}</div>
          <div className="project-sub">
            {summary
              ? `${summary.project} / ${summary.board} / ${summary.schematic} / ${summary.page}`
              : "从 fixtures/<case>/summary.json 读取真实网表"}
          </div>
        </div>
        <div className="project-actions">
          <button className="ghost" onClick={onOpenSettings}>
            {modelConfigured ? "更换我的 Key" : "填写我的 Key"}
          </button>
          <button onClick={onRun}>用我的 Key 运行</button>
        </div>
      </div>

      <div className="project-stats">
        <Metric label="器件" value={String(summary?.componentCount ?? 0)} />
        <Metric label="网络" value={String(summary?.netCount ?? 0)} />
        <Metric label="DRC error" value={String(summary?.drc?.error ?? 0)} />
        <Metric label="DRC warning" value={String(summary?.drc?.warning ?? 0)} />
        <Metric label="事件" value={String(events.length)} />
      </div>

      <div className="project-body">
        <div className="schematic-pane">
          {summary && imageOk ? (
            <img
              src={`/api/cases/${caseId}/preview`}
              alt={`${summary.title} schematic`}
              onError={() => setImageOk(false)}
            />
          ) : (
            <div className="schematic-placeholder">
              <div>原理图预览</div>
              <small>{summary ? "该案例未生成 PNG" : "正在读取工程…"}</small>
            </div>
          )}
          <div className="schematic-caption">
            真实嘉立创EDA 导出的原理图 PNG · {summary?.componentCount ?? 0} 个器件
          </div>
        </div>

        <div className="tables-pane">
          <div className="table-block">
            <div className="table-title">器件与网络</div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>位号</th>
                    <th>器件</th>
                    <th>值 / 型号</th>
                    <th>网络</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((component) => {
                    const locked = component.locked ?? false;
                    return (
                      <tr key={component.designator} className={locked ? "locked-row" : ""}>
                        <td>
                          <span className="ref">{component.designator}</span>
                          {locked && <span className="badge locked">锁定</span>}
                        </td>
                        <td>{component.device}</td>
                        <td>
                          {component.changed ? (
                            <span>
                              <s>{component.value}</s> → <strong>{component.changed}</strong>
                            </span>
                          ) : (
                            component.value
                          )}
                        </td>
                        <td className="nets">
                          {component.pins
                            .filter((p) => p.net)
                            .map((p) => `${p.pin}:${p.net}`)
                            .join(" · ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {components.length > 12 && (
              <button className="link" onClick={() => setShowAll((v) => !v)}>
                {showAll ? "收起" : `展开全部 ${components.length} 个器件`}
              </button>
            )}
          </div>

          {changes.length > 0 && (
            <div className="table-block">
              <div className="table-title">变更 diff（契约允许项）</div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>操作</th>
                      <th>目标</th>
                      <th>改前</th>
                      <th>改后</th>
                      <th>理由</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.map((change, index) => (
                      <tr key={`${change.target}-${index}`}>
                        <td>{change.op}</td>
                        <td className="ref">{change.target}</td>
                        <td>{change.before ?? "—"}</td>
                        <td className="after">{change.after ?? "—"}</td>
                        <td>{change.reason ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="table-block">
            <div className="table-title">网络连接（前 10）</div>
            <div className="net-grid">
              {netEntries.slice(0, 10).map(([net, pins]) => (
                <div key={net} className="net-chip">
                  <span>{net}</span>
                  <small>{pins.slice(0, 4).join(", ")}</small>
                </div>
              ))}
            </div>
          </div>

          {summary?.drc && summary.drc.items.length > 0 && (
            <div className="table-block">
              <div className="table-title">DRC 结果</div>
              <div className="drc-list">
                {summary.drc.items.slice(0, 6).map((item, index) => (
                  <div key={index} className={`drc-item ${item.type}`}>
                    <span>{item.rule}</span>
                    <small>{item.primitives.join(", ")}</small>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function SettingsModal({
  initial,
  onClose,
  onSaved
}: {
  initial: ModelConfigState;
  onClose: () => void;
  onSaved: (next: ModelConfigState) => void;
}) {
  const [provider, setProvider] = useState(initial.provider ?? "deepseek");
  const [model, setModel] = useState(initial.model ?? "deepseek-flash");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const res = await fetch("/api/model-config", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ provider, model, apiKey, baseUrl: baseUrl || undefined })
      });
      if (!res.ok) {
        setError(`保存失败：${res.status}`);
        return;
      }
      onSaved((await res.json()) as ModelConfigState);
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    await fetch("/api/model-config", { method: "DELETE" });
    onSaved({ configured: false });
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(event) => event.stopPropagation()}>
        <h2>评审模型设置</h2>
        <p className="modal-sub">
          Key 只保存在当前服务进程内存中，按浏览器会话隔离；不写数据库、不写日志、不进仓库。
        </p>

        {initial.configured && (
          <div className="configured">
            当前：{initial.provider} / {initial.model} · Key {initial.keyHint}
          </div>
        )}

        <label>
          供应商
          <select value={provider} onChange={(e) => setProvider(e.target.value)}>
            <option value="deepseek">DeepSeek</option>
            <option value="openai">OpenAI</option>
            <option value="anthropic">Anthropic</option>
            <option value="gemini">Google Gemini</option>
            <option value="custom">自定义 OpenAI-compatible</option>
          </select>
        </label>

        <label>
          模型 ID
          <input value={model} onChange={(e) => setModel(e.target.value)} placeholder="deepseek-flash" />
        </label>

        {provider === "custom" && (
          <label>
            Base URL
            <input
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              placeholder="https://api.example.com/v1"
            />
          </label>
        )}

        <label>
          API Key
          <input
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="sk-..."
            autoComplete="off"
          />
        </label>

        {error && <div className="error">{error}</div>}

        <div className="modal-actions">
          <button onClick={() => void save()} disabled={busy || !apiKey || !model || !provider}>
            {busy ? "保存中…" : "保存并用于本次测试"}
          </button>
          <button className="ghost" onClick={() => void clear()}>
            清除我的 Key
          </button>
          <button className="ghost" onClick={onClose}>
            取消
          </button>
        </div>
      </div>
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

function summaryResult(summary: Summary | undefined, level: string): string | undefined {
  const item = summary?.verification?.find((v) => v.level === level);
  return item?.status;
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
  if (event.type === "approval_required") {
    return String(payload.decision ?? payload.reason ?? "");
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
  const defs: Array<{ id: string; label: string; done: boolean }> = [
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
