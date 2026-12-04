import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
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

type Tab = "overview" | "components" | "nets" | "drc" | "artifacts" | "contract";

const TABS: Array<[Tab, string]> = [
  ["overview", "概览"],
  ["components", "器件"],
  ["nets", "网络"],
  ["drc", "DRC"],
  ["artifacts", "产物"],
  ["contract", "契约"]
];

export function CaseDetail() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [summary, setSummary] = useState<Summary | undefined>();
  const [contract, setContract] = useState<Contract | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [tab, setTab] = useState<Tab>("overview");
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
