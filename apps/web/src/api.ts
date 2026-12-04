export type RunStatus =
  | "queued"
  | "running"
  | "waiting_approval"
  | "passed"
  | "failed"
  | "aborted";

export interface Run {
  id: string;
  caseId: string;
  model: string;
  mode: "mock" | "live";
  status: RunStatus;
  startedAt: string;
  finishedAt?: string;
  result?: "passed" | "failed" | "aborted";
}

export interface RunEvent {
  seq: number;
  ts: string;
  runId: string;
  type: string;
  payload: Record<string, unknown>;
}

export interface CaseInfo {
  id: string;
  title: string;
  componentCount: number;
  netCount: number;
  drcError: number;
  drcWarning: number;
  hasPreview: boolean;
  hasBom?: boolean;
  hasNetlist?: boolean;
  hasDrc?: boolean;
  hasContract?: boolean;
  hasPcb?: boolean;
  hasGerber?: boolean;
}

export interface SummaryComponent {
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

export interface SummaryChange {
  op: string;
  target: string;
  before?: string;
  after?: string;
  reason?: string;
}

export interface SummaryDrc {
  error: number;
  warning: number;
  items: Array<{ type: string; rule: string; primitives: string[] }>;
}

export interface SummaryVerification {
  level: string;
  status: string;
  detail: string;
}

export interface Summary {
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
  drc: SummaryDrc;
  changes?: SummaryChange[];
  locked?: { nets?: string[]; components?: string[] };
  verification?: SummaryVerification[];
  mcuSubstitution?: {
    from: string;
    to: string;
    supplierPart?: string;
    netlistChanges?: number;
  };
  connectorCostDown?: {
    from: string;
    to: string;
    fromPart?: string;
    toPart?: string;
    pinsRemoved?: number;
    ccPullDown?: string;
  };
  industrialInput?: {
    input: string;
    connector?: string;
    fuse?: string;
    tvs?: string;
    buck?: string;
    rail5v?: string;
    ldo?: string;
    passives?: Record<string, string>;
  };
  pcb?: {
    routed?: boolean;
    layers?: number;
    board_mm?: [number, number];
    components?: number;
    tracks?: number;
    vias?: number;
    drc?: string;
    layout?: string;
    preview?: string;
    gerber?: string;
    pickAndPlace?: string;
    bom?: string;
    pdf?: string;
    drcReport?: string;
  };
}

export interface Stats {
  totalRuns: number;
  passed: number;
  failed: number;
  aborted: number;
  running: number;
  liveRuns: number;
  mockRuns: number;
  passRate: number;
  avgDurationMs: number;
  caseCount: number;
  models: Array<{ model: string; count: number }>;
  recent: Run[];
}

export interface HealthCheck {
  id: string;
  name: string;
  ok: boolean;
  detail: string;
}

export interface HealthReport {
  ok: boolean;
  time: string;
  checks: HealthCheck[];
}

export interface ModelConfigState {
  configured: boolean;
  provider?: string;
  model?: string;
  baseUrl?: string;
  keyHint?: string;
}

export interface Contract {
  change_id?: string;
  base_project?: string;
  request?: { type?: string; description?: string };
  locked?: { nets?: string[]; components?: string[]; interfaces?: string[] };
  constraints?: Record<string, unknown>;
  allowed_changes?: Array<{
    op?: string;
    targets?: string[];
    fields?: string[];
    reason?: string;
  }>;
  verify?: Record<string, string>;
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(init?.headers ?? {})
    }
  });
  if (!response.ok) {
    throw new Error(`${response.status} ${await response.text()}`);
  }
  return (await response.json()) as T;
}

export const api = {
  runs: () => request<Run[]>("/api/runs"),
  run: (id: string) => request<Run>(`/api/runs/${id}`),
  runEvents: (id: string, after = -1) =>
    request<RunEvent[]>(`/api/runs/${id}/events?after=${after}`),
  runArtifacts: (id: string) =>
    request<Array<{ id: string; name: string; path: string; sha256: string }>>(
      `/api/runs/${id}/artifacts`
    ),
  cases: () => request<CaseInfo[]>("/api/cases"),
  summary: (id: string) => request<Summary>(`/api/cases/${id}/summary`),
  contract: (id: string) => request<Contract>(`/api/cases/${id}/contract`),
  drc: (id: string) => request<SummaryDrc>(`/api/cases/${id}/drc`),
  stats: () => request<Stats>("/api/stats"),
  doctor: () => request<HealthReport>("/api/doctor"),
  modelConfig: () => request<ModelConfigState>("/api/model-config"),
  saveModelConfig: (body: {
    provider: string;
    model: string;
    apiKey: string;
    baseUrl?: string;
  }) =>
    request<ModelConfigState>("/api/model-config", {
      method: "POST",
      body: JSON.stringify(body)
    }),
  clearModelConfig: () =>
    request<ModelConfigState>("/api/model-config", { method: "DELETE" }),
  startRun: (body: {
    caseId: string;
    mode: "mock" | "live";
    requireApproval?: boolean;
    prompt?: string;
    task?: "inspect" | "eco-sensor-output" | "eco-fault-injection" | "eco-mcu-substitution" | "eco-connector-costdown" | "eco-industrial-input" | "router-from-scratch";
  }) =>
    request<Run>("/api/runs", {
      method: "POST",
      body: JSON.stringify(body)
    }),
  approve: (id: string) =>
    request<{ ok: boolean }>(`/api/runs/${id}/approve`, { method: "POST" }),
  reject: (id: string) =>
    request<{ ok: boolean }>(`/api/runs/${id}/reject`, { method: "POST" }),
  abort: (id: string) =>
    request<{ ok: boolean }>(`/api/runs/${id}/abort`, { method: "POST" })
};

export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "—";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const minutes = Math.floor(ms / 60_000);
  const seconds = Math.round((ms % 60_000) / 1000);
  return `${minutes}m ${seconds}s`;
}

export function fmtTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("zh-CN", { hour12: false });
  } catch {
    return iso;
  }
}

export function statusLabel(status: RunStatus | string): string {
  switch (status) {
    case "queued":
      return "排队";
    case "running":
      return "运行中";
    case "waiting_approval":
      return "待审批";
    case "passed":
      return "通过";
    case "failed":
      return "失败";
    case "aborted":
      return "已终止";
    default:
      return status;
  }
}

export function statusTone(status: RunStatus | string): string {
  switch (status) {
    case "passed":
      return "good";
    case "failed":
      return "bad";
    case "waiting_approval":
      return "warn";
    case "running":
      return "live";
    default:
      return "muted";
  }
}
