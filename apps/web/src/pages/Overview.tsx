import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, fmtDuration, type HealthReport, type Stats } from "../api.ts";
import { useLive } from "../live.tsx";
import {
  Badge,
  Card,
  CaseCard,
  Empty,
  PageHeader,
  RunStatusBadge,
  Stat,
  timeAgo
} from "../components/ui.tsx";

export function Overview() {
  const { cases, runs, modelConfig, revision } = useLive();
  const [stats, setStats] = useState<Stats | undefined>();
  const [health, setHealth] = useState<HealthReport | undefined>();
  const navigate = useNavigate();

  useEffect(() => {
    void api.stats().then(setStats).catch(() => undefined);
    void api.doctor().then(setHealth).catch(() => undefined);
  }, [revision]);

  const recent = runs.slice(0, 6);

  return (
    <div className="page">
      <PageHeader
        eyebrow="OVERVIEW"
        title="硬件改版控制台"
        description="在既有 .eprj3 工程上做可验证的增量改版：契约、执行、验证、证据。"
        actions={
          <>
            <Link className="btn ghost" to="/cases">
              浏览案例
            </Link>
            <Link className="btn" to="/workbench">
              新建运行
            </Link>
          </>
        }
      />

      <div className="stat-grid">
        <Stat label="运行总数" value={String(stats?.totalRuns ?? runs.length)} hint={`${stats?.liveRuns ?? 0} 次实时 / ${stats?.mockRuns ?? 0} 次演示`} />
        <Stat
          label="通过率"
          value={stats ? `${Math.round(stats.passRate * 100)}%` : "—"}
          hint={`${stats?.passed ?? 0} 通过 / ${stats?.failed ?? 0} 失败`}
          tone={stats && stats.passRate >= 0.8 ? "good" : ""}
        />
        <Stat label="平均耗时" value={stats ? fmtDuration(stats.avgDurationMs) : "—"} hint="已完成的运行" />
        <Stat label="案例" value={String(stats?.caseCount ?? cases.length)} hint="官方 / 自建 / 演示" />
        <Stat label="进行中" value={String(stats?.running ?? 0)} hint="运行中或待审批" tone={stats?.running ? "live" : ""} />
      </div>

      <div className="overview-grid">
        <Card
          title="最近运行"
          subtitle="实时事件与结果"
          action={
            <Link className="link" to="/runs">
              查看全部
            </Link>
          }
          className="span-2"
        >
          {recent.length === 0 ? (
            <Empty title="还没有运行记录" description="从演示运行或工作台开始。" action={<Link className="btn small" to="/workbench">新建运行</Link>} />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>运行</th>
                    <th>案例</th>
                    <th>模型</th>
                    <th>模式</th>
                    <th>状态</th>
                    <th>耗时</th>
                    <th>时间</th>
                  </tr>
                </thead>
                <tbody>
                  {recent.map((run) => {
                    const duration = run.finishedAt
                      ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime()
                      : undefined;
                    return (
                      <tr key={run.id} className="clickable" onClick={() => navigate(`/runs/${run.id}`)}>
                        <td className="mono">{run.id.slice(-12)}</td>
                        <td>{run.caseId}</td>
                        <td className="mono">{run.model}</td>
                        <td>{run.mode}</td>
                        <td>
                          <RunStatusBadge status={run.status} />
                        </td>
                        <td>{duration ? fmtDuration(duration) : "—"}</td>
                        <td>{timeAgo(run.startedAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="系统状态" subtitle="本地 EDA / Pi / 模型" action={<Link className="link" to="/settings">设置</Link>}>
          {!health ? (
            <div className="empty">检查中…</div>
          ) : (
            <div className="health-list">
              {health.checks.map((check) => (
                <div key={check.id} className="health-row">
                  <span className={`status-dot ${check.ok ? "good" : "bad"}`} />
                  <div>
                    <strong>{check.name}</strong>
                    <small>{check.detail}</small>
                  </div>
                  <Badge tone={check.ok ? "good" : "bad"}>{check.ok ? "OK" : "FAIL"}</Badge>
                </div>
              ))}
            </div>
          )}
          <div className="quick-note">
            评审可在 <Link to="/settings">设置</Link> 里填写自己的模型 Key；Key 只保存在服务端内存。
          </div>
          <div className="model-chip">
            <span className={`status-dot ${modelConfig.configured ? "good" : "warn"}`} />
            {modelConfig.configured
              ? `${modelConfig.provider} / ${modelConfig.model}`
              : "尚未配置评审 Key"}
          </div>
        </Card>
      </div>

      <div className="section-head">
        <div>
          <div className="eyebrow">CASES</div>
          <h2>工程案例</h2>
        </div>
        <Link className="link" to="/cases">
          全部案例
        </Link>
      </div>
      <div className="case-grid">
        {cases.map((info) => (
          <CaseCard key={info.id} info={info} onRun={() => navigate(`/workbench?case=${encodeURIComponent(info.id)}`)} />
        ))}
      </div>
    </div>
  );
}
