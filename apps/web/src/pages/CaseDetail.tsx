import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, type Contract, type Summary } from "../api.ts";
import { useLive } from "../live.tsx";
import {
  Badge,
  Card,
  Empty,
  ErrorBox,
  Loading,
  PageHeader,
  Stat
} from "../components/ui.tsx";
import {
  ComponentTable,
  ContractView,
  DiffTable,
  DrcList,
  NetPills,
  SummaryOverview
} from "../components/Panels.tsx";

type Tab = "overview" | "components" | "nets" | "drc" | "pcb" | "artifacts" | "contract";

const TABS: Array<[Tab, string]> = [
  ["overview", "概览"],
  ["components", "器件"],
  ["nets", "网络"],
  ["drc", "DRC"],
  ["pcb", "PCB"],
  ["artifacts", "产物"],
  ["contract", "契约"]
];

export function CaseDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<Summary | undefined>();
  const [contract, setContract] = useState<Contract | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [params] = useSearchParams();
  const requestedTab = params.get("tab") as Tab | null;
  const [tab, setTab] = useState<Tab>(
    requestedTab && TABS.some(([value]) => value === requestedTab) ? requestedTab : "overview"
  );
  const { cases } = useLive();
  const info = cases.find((item) => item.id === id);
  const canPreview = info?.hasPreview ?? true;

  useEffect(() => {
    setSummary(undefined);
    setContract(undefined);
    setError(undefined);
    void Promise.all([
      api.summary(id).then(setSummary),
      api.contract(id).then(setContract).catch(() => undefined)
    ]).catch((err) => setError(String(err)));
  }, [id]);

  if (error) return <div className="page"><ErrorBox message={error} /></div>;
  if (!summary) return <div className="page"><Loading label="读取工程数据…" /></div>;

  return (
    <div className="page">
      <PageHeader
        eyebrow="CASE"
        title={summary.title}
        description={`${summary.project} / ${summary.board} / ${summary.schematic} / ${summary.page}`}
        actions={
          <>
            <Link className="btn ghost" to="/cases">
              返回案例
            </Link>
            <button className="btn" onClick={() => navigate(`/workbench?case=${encodeURIComponent(id)}`)}>
              用此案例运行
            </button>
          </>
        }
      />

      <div className="case-hero">
        <div className="case-hero-image">
          {canPreview ? (
            <img src={`/api/cases/${id}/preview`} alt={summary.title} />
          ) : (
            <div className="schematic-placeholder">
              <div>该案例没有原理图 PNG</div>
              <small>演示案例使用 summary + diff 展示</small>
            </div>
          )}
          <div className="image-note">
            {canPreview ? "真实嘉立创EDA 导出的原理图 PNG" : "演示案例 · 无工程 PNG"}
          </div>
        </div>
        <div className="case-hero-side">
          <div className="stat-grid compact">
            <Stat label="器件" value={String(summary.componentCount)} />
            <Stat label="网络" value={String(summary.netCount)} />
            <Stat label="DRC error" value={String(summary.drc.error)} tone={summary.drc.error ? "bad" : "good"} />
            <Stat label="DRC warning" value={String(summary.drc.warning)} tone={summary.drc.warning ? "warn" : ""} />
          </div>
          <SummaryOverview summary={summary} />
          {summary.industrialInput && (
            <div className="pcb-badge-row industrial-row">
              <Badge tone="live">工业输入</Badge>
              <span>
                {summary.industrialInput.input} · {summary.industrialInput.buck} → 5V ·{" "}
                {summary.industrialInput.ldo} → 3.3V
              </span>
            </div>
          )}
          {summary.connectorCostDown && (
            <div className="pcb-badge-row costdown-row">
              <Badge tone="warn">连接器降本</Badge>
              <span>
                {summary.connectorCostDown.from} → {summary.connectorCostDown.to} · 引脚 -
                {summary.connectorCostDown.pinsRemoved ?? 0}
              </span>
            </div>
          )}
          {summary.mcuSubstitution && (
            <div className="pcb-badge-row mcu-row">
              <Badge tone="info">MCU 国产替代</Badge>
              <span>
                {summary.mcuSubstitution.from} → {summary.mcuSubstitution.to} · 网络变化{" "}
                {summary.mcuSubstitution.netlistChanges ?? 0}
              </span>
            </div>
          )}
          {summary.pcb?.routed && (
            <div className="pcb-badge-row">
              <Badge tone="good">PCB 已布线</Badge>
              <span>
                {summary.pcb.layers} 层 · {summary.pcb.tracks} 走线 · {summary.pcb.vias} 过孔 · DRC{" "}
                {summary.pcb.drc}
              </span>
            </div>
          )}
          <div className="lock-summary">
            <h4>锁定约束</h4>
            <div className="pill-row">
              {(summary.locked?.nets ?? []).map((net) => (
                <span key={net} className="pill warn">{net}</span>
              ))}
              {(summary.locked?.components ?? []).map((ref) => (
                <span key={ref} className="pill warn">{ref}</span>
              ))}
              {!summary.locked?.nets?.length && !summary.locked?.components?.length && (
                <span className="muted">该案例没有显式锁定项</span>
              )}
            </div>
          </div>
          <div className="artifact-actions">
            {canPreview && (
              <a className="btn ghost small" href={`/api/cases/${id}/preview`} target="_blank" rel="noreferrer">
                原理图 PNG
              </a>
            )}
            {info?.hasNetlist && (
              <a className="btn ghost small" href={`/api/cases/${id}/netlist`} target="_blank" rel="noreferrer">
                网表 JSON
              </a>
            )}
            {info?.hasBom && (
              <a className="btn ghost small" href={`/api/cases/${id}/bom`}>
                BOM XLSX
              </a>
            )}
            {info?.hasDrc && (
              <a className="btn ghost small" href={`/api/cases/${id}/drc`} target="_blank" rel="noreferrer">
                DRC JSON
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="tabs">
        {TABS.map(([value, label]) => (
          <button key={value} className={tab === value ? "active" : ""} onClick={() => setTab(value)}>
            {label}
          </button>
        ))}
      </div>

      {tab === "overview" && (
        <div className="two-col">
          <Card title="变更 diff" subtitle="契约允许的改版项">
            <DiffTable changes={summary.changes} />
          </Card>
          <Card title="验证状态" subtitle="只读巡检 / 演示结果">
            <div className="verify-summary-list">
              {(summary.verification ?? []).map((item) => (
                <div key={item.level} className={`verify-summary-row ${item.status}`}>
                  <Badge tone={item.status === "passed" ? "good" : item.status === "failed" ? "bad" : "muted"}>
                    {item.level}
                  </Badge>
                  <span>{item.detail}</span>
                  <strong>{item.status}</strong>
                </div>
              ))}
              {!summary.verification?.length && <Empty title="没有验证记录" />}
            </div>
          </Card>
        </div>
      )}

      {tab === "components" && (
        <Card title={`器件清单（${summary.componentCount}）`} subtitle="来自真实网表">
          <ComponentTable components={summary.components} />
        </Card>
      )}

      {tab === "nets" && (
        <Card title={`网络连接（${summary.netCount}）`} subtitle="引脚 → 网络">
          <NetPills nets={summary.nets} limit={100} />
        </Card>
      )}

      {tab === "drc" && (
        <Card title="DRC 结果" subtitle="SCH_Drc.check(true,false,true)">
          <DrcList drc={summary.drc} />
        </Card>
      )}

      {tab === "pcb" && (
        <Card
          title="PCB 布局与制造文件"
          subtitle={
            summary.pcb?.board_mm
              ? `${summary.pcb.board_mm[0]} × ${summary.pcb.board_mm[1]} mm · ${summary.pcb.layers ?? 2} 层 · ${
                  summary.pcb.layout ?? "自动布局"
                } + 经典引擎自动布线`
              : undefined
          }
        >
          {!summary.pcb?.routed ? (
            <Empty title="该案例还没有布线 PCB" description="原理图级案例不包含 PCB 制造文件。" />
          ) : (
            <div className="pcb-panel">
              <div className="pcb-preview">
                <img src={`/api/cases/${id}/pcb-preview`} alt="PCB preview" />
                <div className="image-note">
                  顶层丝印 / 器件 / 板框预览；铜层见 Gerber。
                </div>
              </div>
              <div className="pcb-side">
                <div className="stat-grid compact">
                  <Stat label="层数" value={String(summary.pcb.layers)} />
                  <Stat label="走线" value={String(summary.pcb.tracks)} />
                  <Stat label="过孔" value={String(summary.pcb.vias)} />
                  <Stat label="DRC" value={summary.pcb.drc ?? "—"} tone={summary.pcb.drc === "passed" ? "good" : "bad"} />
                </div>
                <div className="artifact-grid">
                  {[
                    ["Gerber ZIP", "gerber"],
                    ["坐标 CSV", "pick-and-place"],
                    ["PCB BOM", "pcb-bom"],
                    ["PCB PDF", "pcb-pdf"],
                    ["PCB DRC", "pcb-drc"]
                  ].map(([label, route]) => (
                    <a key={route} className="artifact-card" href={`/api/cases/${id}/${route}`} target="_blank" rel="noreferrer">
                      <span className="artifact-icon">▧</span>
                      <div>
                        <strong>{label}</strong>
                        <small>{route}</small>
                      </div>
                    </a>
                  ))}
                </div>
                <p className="muted pcb-note">
                  布线引擎：经典引擎（optimization=1）；DRC 0 违规。极速引擎在该板上返回 0 走线，
                  因此保留可复现的经典引擎结果。
                </p>
              </div>
            </div>
          )}
        </Card>
      )}

      {tab === "artifacts" && (
        <Card title="可下载产物" subtitle="全部由编辑器真实导出">
          <div className="artifact-grid">
            {[
              canPreview && ["原理图 PNG", "preview", "image/png"],
              info?.hasNetlist && ["网表 JSON", "netlist", "application/json"],
              info?.hasBom && ["BOM XLSX", "bom", "xlsx"],
              info?.hasDrc && ["DRC JSON", "drc", "application/json"],
              ["总结 JSON", "summary", "application/json"],
              info?.hasContract && ["契约 JSON", "contract", "application/json"]
            ].filter(Boolean).map((row) => {
              const [label, name, type] = row as [string, string, string];
              return (
              <a key={name} className="artifact-card" href={`/api/cases/${id}/${name}`} target="_blank" rel="noreferrer">
                <span className="artifact-icon">{type === "image/png" ? "▧" : "▤"}</span>
                <div>
                  <strong>{label}</strong>
                  <small>{name}</small>
                </div>
              </a>
              );
            })}
          </div>
        </Card>
      )}

      {tab === "contract" && (
        <Card title="可执行变更契约" subtitle="没有契约不允许写工程">
          <ContractView contract={contract} />
        </Card>
      )}
    </div>
  );
}
