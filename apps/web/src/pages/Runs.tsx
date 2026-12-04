import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { fmtDuration, statusLabel, statusTone, type RunStatus } from "../api.ts";
import { useLive } from "../live.tsx";
import { Badge, Empty, PageHeader } from "../components/ui.tsx";

type StatusFilter = "all" | "active" | "passed" | "failed" | "approval";
type ModeFilter = "all" | "live" | "mock";

export function Runs() {
  const { runs } = useLive();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [mode, setMode] = useState<ModeFilter>("all");
  const [search, setSearch] = useState("");
  const navigate = useNavigate();

  const filtered = useMemo(() => {
    return runs.filter((run) => {
      if (mode !== "all" && run.mode !== mode) return false;
      if (status === "active" && !["running", "queued"].includes(run.status)) return false;
      if (status === "approval" && run.status !== "waiting_approval") return false;
      if (status === "passed" && run.status !== "passed") return false;
      if (status === "failed" && !["failed", "aborted"].includes(run.status)) return false;
      if (search.trim()) {
        const query = search.toLowerCase();
        return (
          run.id.toLowerCase().includes(query) ||
          run.caseId.toLowerCase().includes(query) ||
          run.model.toLowerCase().includes(query)
        );
      }
      return true;
    });
  }, [runs, status, mode, search]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="RUNS"
        title="运行记录"
        description="每次运行都有事件、验证、产物与模型记录。"
        actions={
          <div className="header-actions">
            <Link className="btn ghost" to="/compare">
              对比运行
            </Link>
            <Link className="btn" to="/workbench">
              新建运行
            </Link>
          </div>
        }
      />

      <div className="toolbar">
        <div className="segmented">
          {(
            [
              ["all", "全部"],
              ["active", "进行中"],
              ["approval", "待审批"],
              ["passed", "通过"],
              ["failed", "失败"]
            ] as Array<[StatusFilter, string]>
          ).map(([value, label]) => (
            <button key={value} className={status === value ? "active" : ""} onClick={() => setStatus(value)}>
              {label}
            </button>
          ))}
        </div>
        <div className="segmented">
          {(
            [
              ["all", "全部模式"],
              ["live", "实时"],
              ["mock", "演示"]
            ] as Array<[ModeFilter, string]>
          ).map(([value, label]) => (
            <button key={value} className={mode === value ? "active" : ""} onClick={() => setMode(value)}>
              {label}
            </button>
          ))}
        </div>
        <input
          className="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="搜索 run id / case / model"
        />
        <span className="muted">{filtered.length} 条</span>
      </div>

      {filtered.length === 0 ? (
        <Empty
          title="没有匹配的运行"
          description="调整筛选条件，或创建一个新的运行。"
          action={
            <Link className="btn small" to="/workbench">
              新建运行
            </Link>
          }
        />
      ) : (
        <div className="table-card">
          <table>
            <thead>
              <tr>
                <th>运行</th>
                <th>案例</th>
                <th>模型</th>
                <th>模式</th>
                <th>状态</th>
                <th>耗时</th>
                <th>开始时间</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((run) => {
                const duration = run.finishedAt
                  ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()
                  : undefined;
                return (
                  <tr key={run.id} className="clickable" onClick={() => navigate(`/runs/${run.id}`)}>
                    <td className="mono">{run.id}</td>
                    <td>
                      <Link className="link" to={`/cases/${run.caseId}`} onClick={(event) => event.stopPropagation()}>
                        {run.caseId}
                      </Link>
                    </td>
                    <td className="mono">{run.model}</td>
                    <td>
                      <Badge tone={run.mode === "live" ? "live" : "muted"}>{run.mode}</Badge>
                    </td>
                    <td>
                      <Badge tone={statusTone(run.status) as "good" | "bad" | "warn" | "live" | "muted"}>
                        {statusLabel(run.status as RunStatus)}
                      </Badge>
                    </td>
                    <td>{duration !== undefined ? fmtDuration(duration) : "—"}</td>
                    <td>{new Date(run.startedAt).toLocaleString("zh-CN", { hour12: false })}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
