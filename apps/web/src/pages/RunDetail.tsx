import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  api,
  fmtDuration,
  statusLabel,
  statusTone,
  type Contract,
  type Run,
  type RunEvent,
  type Summary
} from "../api.ts";
import { useLive, useRunEvents } from "../live.tsx";
import { DAG, dagStatus } from "../components/DAG.tsx";
import { EventStream } from "../components/EventStream.tsx";
import { VerificationLadder, verificationFromSummary } from "../components/VerificationLadder.tsx";
import { ContractView, DiffTable, DrcList } from "../components/Panels.tsx";
import { Badge, Card, Empty, ErrorBox, Loading, PageHeader, Stat } from "../components/ui.tsx";

type Tab = "live" | "verify" | "change" | "artifacts";

const TABS: Array<[Tab, string]> = [
  ["live", "实时"],
  ["verify", "验证"],
  ["change", "变更"],
  ["artifacts", "产物"]
];

export function RunDetail() {
  const { id = "" } = useParams();
  const { runs, refreshRuns } = useLive();
  const events = useRunEvents(id);
  const [loaded, setLoaded] = useState<Run | undefined>();
  const [summary, setSummary] = useState<Summary | undefined>();
  const [caseContract, setCaseContract] = useState<Contract | undefined>();
  const [tab, setTab] = useState<Tab>("live");
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  const run = runs.find((item) => item.id === id) ?? loaded;

  useEffect(() => {
    setError(undefined);
    void api.run(id).then(setLoaded).catch((err) => setError(String(err)));
  }, [id]);

  useEffect(() => {
    if (!run?.caseId) return;
    void api.summary(run.caseId).then(setSummary).catch(() => undefined);
    void api.contract(run.caseId).then(setCaseContract).catch(() => undefined);
  }, [run?.caseId]);

  const lastApproval = [...events].reverse().find((event) => event.type === "approval_required");
  const approvalPending =
    Boolean(lastApproval) &&
    !("decision" in (lastApproval?.payload ?? {})) &&
    !["passed", "failed", "aborted"].includes(run?.status ?? "");

  const contractFromEvent = events
    .map((event) => event.payload.contract as Contract | undefined)
    .find(Boolean);
  const contract = contractFromEvent ?? caseContract;

  const status = useMemo(() => dagStatus(events), [events]);
  const verification = useMemo(() => verificationFromEvents(events), [events]);
  const summaryVerification = useMemo(() => verificationFromSummary(summary?.verification), [summary]);
  const patches = useMemo(() => patchesFromEvents(events), [events]);
  const artifacts = useMemo(() => artifactsFromEvents(events), [events]);
  const agentText = useMemo(
    () =>
      events
        .filter((event) => event.type === "assistant_text")
        .map((event) => String(event.payload.delta ?? ""))
        .join(""),
    [events]
  );

  const act = async (kind: "approve" | "reject" | "abort") => {
    setBusy(true);
    try {
      if (kind === "approve") await api.approve(id);
      if (kind === "reject") await api.reject(id);
      if (kind === "abort") await api.abort(id);
      await refreshRuns();
      setLoaded(await api.run(id));
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <div className="page"><ErrorBox message={error} /></div>;
  if (!run) return <div className="page"><Loading label="读取运行…" /></div>;

  const duration = run.finishedAt
    ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()
    : undefined;

  return (
    <div className="page">
      <PageHeader
        eyebrow="RUN"
        title={`${run.caseId} · ${run.id.slice(-8)}`}
        description={`${run.model} · ${run.mode} · 开始于 ${new Date(run.startedAt).toLocaleString("zh-CN", { hour12: false })}`}
        actions={
          <>
            <Link className="btn ghost" to="/runs">
              返回运行
            </Link>
            <Link className="btn ghost" to={`/cases/${run.caseId}`}>
              查看案例
            </Link>
            {approvalPending && (
              <>
                <button className="btn" disabled={busy} onClick={() => void act("approve")}>
                  批准执行
                </button>
                <button className="btn danger" disabled={busy} onClick={() => void act("reject")}>
                  拒绝
                </button>
              </>
            )}
            {["running", "waiting_approval", "queued"].includes(run.status) && (
              <button className="btn ghost" disabled={busy} onClick={() => void act("abort")}>
                终止
              </button>
            )}
          </>
        }
      />

      <div className="run-header">
        <Badge tone={statusTone(run.status) as "good" | "bad" | "warn" | "live" | "muted"}>
          {statusLabel(run.status)}
        </Badge>
        <span className="mono">{run.model}</span>
        <span>{run.mode}</span>
        <span>{duration !== undefined ? fmtDuration(duration) : "进行中"}</span>
        <span>{events.length} 个事件</span>
        {summary && <span>{summary.componentCount} 器件 / {summary.netCount} 网络</span>}
      </div>

      {approvalPending && contract && (
        <div className="approval-banner">
          <div>
            <div className="eyebrow">APPROVAL REQUIRED</div>
            <h3>{contract.change_id ?? "ECO"}</h3>
            <p>{contract.request?.description ?? "Agent 已生成变更契约，等待人工批准。"}</p>
          </div>
          <div className="approval-facts">
            <span>锁定网络 {(contract.locked?.nets ?? []).length}</span>
            <span>锁定器件 {(contract.locked?.components ?? []).length}</span>
            <span>允许变更 {(contract.allowed_changes ?? []).length}</span>
          </div>
          <div className="approval-actions">
            <button className="btn" disabled={busy} onClick={() => void act("approve")}>
              批准并继续
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => void act("reject")}>
              拒绝
            </button>
          </div>
        </div>
      )}

      <div className="stat-grid compact">
        <Stat label="事件" value={String(events.length)} />
        <Stat label="工具调用" value={String(events.filter((event) => event.type === "tool_call" && event.payload.phase === "start").length)} />
        <Stat label="patch" value={String(patches.length)} />
        <Stat label="工具错误" value={String(status.errors)} hint="可恢复的探索错误" tone={status.errors ? "warn" : ""} />
        <Stat label="产物" value={String(artifacts.length)} />
      </div>

      <div className="tabs">
        {TABS.map(([value, label]) => (
          <button key={value} className={tab === value ? "active" : ""} onClick={() => setTab(value)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "live" && (
        <div className="run-live-grid">
          <Card title="实时任务 DAG" subtitle="需求 → EDA → patch → 验证 → 证据">
            <DAG events={events} />
          </Card>
          <Card title="Agent 输出" subtitle="DeepSeek 流式文本">
            {agentText ? (
              <div className="markdown-body">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{agentText}</ReactMarkdown>
              </div>
            ) : (
              <div className="empty">等待模型输出…</div>
            )}
          </Card>
          <Card title="实时事件" subtitle="工具调用与验证" className="span-2">
            <EventStream events={events} height={340} />
          </Card>
        </div>
      )}

      {tab === "verify" && (
        <div className="two-col">
          <Card title="验证阶梯" subtitle="V0–V5">
            <VerificationLadder results={{ ...summaryVerification, ...verification }} summary={summary?.verification} />
          </Card>
          <Card title="验证明细" subtitle="来自运行事件">
            <div className="detail-list">
              {events.filter((event) => event.type === "verification_result").map((event) => (
                <div key={event.seq} className={`detail-row ${event.payload.status}`}>
                  <Badge tone={event.payload.status === "passed" ? "good" : event.payload.status === "failed" ? "bad" : "muted"}>
                    {String(event.payload.level ?? "?")}
                  </Badge>
                  <span>{String(event.payload.name ?? "")}</span>
                  <span className="muted">{String(event.payload.detail ?? "")}</span>
                </div>
              ))}
              {events.every((event) => event.type !== "verification_result") && (
                <Empty
                  title="本次运行没有写入验证事件"
                  description="实时巡检只读；ERC/DRC 结果见案例页。"
                />
              )}
            </div>
            {summary && (
              <div className="verify-drc">
                <h4>案例 DRC</h4>
                <DrcList drc={summary.drc} />
              </div>
            )}
          </Card>
          <Card title="变更契约" subtitle="没有契约不允许写工程" className="span-2">
            <ContractView contract={contract} />
          </Card>
        </div>
      )}

      {tab === "change" && (
        <div className="two-col">
          <Card title="变更契约" subtitle="锁定的内容与允许的变更">
            <ContractView contract={contract} />
          </Card>
          <Card title="Patch 序列" subtitle="来自运行事件">
            {patches.length === 0 ? (
              <Empty title="本次运行没有 patch" description="只读巡检不会写入工程。" />
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>操作</th>
                      <th>目标</th>
                      <th>改前</th>
                      <th>改后</th>
                      <th>理由</th>
                    </tr>
                  </thead>
                  <tbody>
                    {patches.map((patch, index) => (
                      <tr key={index}>
                        <td>{index + 1}</td>
                        <td className="mono">{String(patch.op ?? "")}</td>
                        <td className="ref">{String(patch.target ?? "")}</td>
                        <td>{String(patch.before ?? "—")}</td>
                        <td className="text-good">{String(patch.after ?? "—")}</td>
                        <td>{String(patch.reason ?? "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {summary?.changes && (
              <>
                <h4>案例 diff</h4>
                <DiffTable changes={summary.changes} />
              </>
            )}
          </Card>
        </div>
      )}

      {tab === "artifacts" && (
        <Card title="产物" subtitle="运行产物与案例导出">
          {artifacts.length === 0 ? (
            <Empty title="本次运行没有登记产物" description="Mock 运行会记录 ECO.md / netlist.diff；真实导出见案例页。" />
          ) : (
            <div className="artifact-grid">
              {artifacts.map((artifact, index) => (
                <div key={index} className="artifact-card static">
                  <span className="artifact-icon">▤</span>
                  <div>
                    <strong>{artifact.name}</strong>
                    <small>{artifact.path}</small>
                  </div>
                </div>
              ))}
            </div>
          )}
          {summary && (
            <div className="artifact-links">
              <a className="btn ghost small" href={`/api/cases/${run.caseId}/preview`} target="_blank" rel="noreferrer">
                原理图 PNG
              </a>
              <a className="btn ghost small" href={`/api/cases/${run.caseId}/netlist`} target="_blank" rel="noreferrer">
                网表 JSON
              </a>
              <a className="btn ghost small" href={`/api/cases/${run.caseId}/bom`}>
                BOM XLSX
              </a>
              <a className="btn ghost small" href={`/api/cases/${run.caseId}/drc`} target="_blank" rel="noreferrer">
                DRC JSON
              </a>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function verificationFromEvents(events: RunEvent[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const event of events) {
    if (event.type === "verification_result") {
      const level = String(event.payload.level ?? "");
      const status = String(event.payload.status ?? "");
      if (level) result[level] = status;
    }
  }
  return result;
}

function patchesFromEvents(events: RunEvent[]): Array<Record<string, unknown>> {
  const ecoPatches: Array<Record<string, unknown>> = [];
  for (const event of events) {
    if (event.type !== "tool_call" || event.payload.phase !== "start") continue;
    const name = String(event.payload.toolName ?? "");
    const args = (event.payload.args ?? {}) as Record<string, unknown>;
    if (name === "eco_add_component") {
      ecoPatches.push({
        op: "add_component",
        target: String(args.designator ?? ""),
        after: String(args.deviceName ?? ""),
        reason: "agent ECO: add sensor/output part"
      });
    } else if (name === "eco_connect_net") {
      ecoPatches.push({
        op: "connect_net",
        target: String(args.net ?? ""),
        reason: "agent ECO: connect pins to net"
      });
    }
  }
  if (ecoPatches.length > 0) return ecoPatches;
  return events
    .filter((event) => event.type === "patch_proposed" || event.type === "patch_applied")
    .map((event) => (event.payload.patch as Record<string, unknown>) ?? {});
}

function artifactsFromEvents(events: RunEvent[]): Array<{ name: string; path: string }> {
  return events
    .filter((event) => event.type === "artifact_written")
    .map((event) => ({
      name: String(event.payload.name ?? "artifact"),
      path: String(event.payload.path ?? "")
    }));
}
