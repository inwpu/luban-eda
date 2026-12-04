import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, fmtDuration, type Run, type RunEvent } from "../api.ts";
import { useLive } from "../live.tsx";
import { Card, PageHeader } from "../components/ui.tsx";

interface Side {
  run?: Run;
  events: RunEvent[];
  artifacts: Array<{ name: string; sha256: string }>;
}

function duration(run?: Run): number {
  if (!run) return 0;
  const start = new Date(run.startedAt).getTime();
  const end = run.finishedAt ? new Date(run.finishedAt).getTime() : Date.now();
  return Math.max(0, end - start);
}

export function Compare() {
  const { runs } = useLive();
  const [params, setParams] = useSearchParams();
  const [a, setA] = useState(params.get("a") ?? runs[0]?.id ?? "");
  const [b, setB] = useState(params.get("b") ?? runs[1]?.id ?? "");
  const [left, setLeft] = useState<Side>({ events: [], artifacts: [] });
  const [right, setRight] = useState<Side>({ events: [], artifacts: [] });
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (!a && runs[0]) setA(runs[0].id);
    if (!b && runs[1]) setB(runs[1].id);
  }, [runs, a, b]);

  useEffect(() => {
    if (!a) return;
    setError(undefined);
    void Promise.all([api.run(a), api.runEvents(a), api.runArtifacts(a)])
      .then(([run, events, artifacts]) => setLeft({ run, events, artifacts }))
      .catch((err) => setError(String(err)));
  }, [a]);

  useEffect(() => {
    if (!b) return;
    setError(undefined);
    void Promise.all([api.run(b), api.runEvents(b), api.runArtifacts(b)])
      .then(([run, events, artifacts]) => setRight({ run, events, artifacts }))
      .catch((err) => setError(String(err)));
  }, [b]);

  useEffect(() => {
    setParams({ a, b }, { replace: true });
  }, [a, b, setParams]);

  const metrics = useMemo(() => {
    const build = (side: Side) => {
      const verification = side.events.filter((event) => event.type === "verification_result");
      return {
        status: side.run?.status ?? "-",
        model: side.run?.model ?? "-",
        mode: side.run?.mode ?? "-",
        duration: side.run ? fmtDuration(duration(side.run)) : "-",
        verificationPassed: verification.filter((event) => event.payload.status === "passed").length,
        verificationFailed: verification.filter((event) => event.payload.status === "failed").length,
        patches: side.events.filter((event) => event.type === "patch_applied").length,
        artifacts: side.artifacts.length,
        errors: side.events.filter((event) => event.type === "error").length
      };
    };
    return { left: build(left), right: build(right) };
  }, [left, right]);

  const rows: Array<[string, keyof typeof metrics.left]> = [
    ["状态", "status"],
    ["模型", "model"],
    ["模式", "mode"],
    ["耗时", "duration"],
    ["验证通过", "verificationPassed"],
    ["验证失败", "verificationFailed"],
    ["变更数", "patches"],
    ["产物数", "artifacts"],
    ["错误数", "errors"]
  ];

  return (
    <div className="page">
      <PageHeader eyebrow="COMPARE" title="运行对比" subtitle="同一案例、不同模型或参数的成功率、验证与产物差异" />
      <div className="compare-pickers">
        <label>
          <span>运行 A</span>
          <select value={a} onChange={(event) => setA(event.target.value)}>
            {runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.id} · {run.caseId} · {run.model}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>运行 B</span>
          <select value={b} onChange={(event) => setB(event.target.value)}>
            {runs.map((run) => (
              <option key={run.id} value={run.id}>
                {run.id} · {run.caseId} · {run.model}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <div className="error-box">{error}</div>}
      <Card title="指标对比" subtitle="来自事件库与产物表">
        <table className="table">
          <thead>
            <tr>
              <th>指标</th>
              <th>
                <Link to={`/runs/${a}`}>{a || "A"}</Link>
              </th>
              <th>
                <Link to={`/runs/${b}`}>{b || "B"}</Link>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, key]) => {
              const leftValue = String(metrics.left[key]);
              const rightValue = String(metrics.right[key]);
              return (
                <tr key={key}>
                  <td>{label}</td>
                  <td className={leftValue !== rightValue ? "diff-cell" : undefined}>{leftValue}</td>
                  <td className={leftValue !== rightValue ? "diff-cell" : undefined}>{rightValue}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
