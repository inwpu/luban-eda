import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useLive } from "../live.tsx";
import { CaseCard, Empty, PageHeader } from "../components/ui.tsx";

type Filter = "all" | "real" | "demo";

export function Cases() {
  const { cases } = useLive();
  const [filter, setFilter] = useState<Filter>("all");
  const navigate = useNavigate();

  const filtered = useMemo(() => {
    if (filter === "real") return cases.filter((item) => !item.id.startsWith("case-01"));
    if (filter === "demo") return cases.filter((item) => item.id.startsWith("case-01"));
    return cases;
  }, [cases, filter]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="CASES"
        title="工程案例"
        description="真实工程与演示案例。点击查看网表、器件、DRC、原理图与产物。"
        actions={
          <div className="segmented">
            {(
              [
                ["all", "全部"],
                ["real", "真实工程"],
                ["demo", "演示"]
              ] as Array<[Filter, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                className={filter === value ? "active" : ""}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />
      {filtered.length === 0 ? (
        <Empty title="没有案例" description="运行 scripts/capture-case.ts 采集真实工程。" />
      ) : (
        <div className="case-grid">
          {filtered.map((info) => (
            <CaseCard
              key={info.id}
              info={info}
              onRun={() => navigate(`/workbench?case=${encodeURIComponent(info.id)}`)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
