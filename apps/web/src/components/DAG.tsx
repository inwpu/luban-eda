import { useMemo } from "react";
import {
  Background,
  Controls,
  ReactFlow,
  type Edge,
  type Node
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { RunEvent } from "../api.ts";

export interface DagStatus {
  plan: boolean;
  eda: boolean;
  patch: boolean;
  verify: boolean;
  report: boolean;
  errors: number;
}

export function dagStatus(events: RunEvent[]): DagStatus {
  const status: DagStatus = {
    plan: false,
    eda: false,
    patch: false,
    verify: false,
    report: false,
    errors: 0
  };
  for (const event of events) {
    if (event.type === "plan_created") status.plan = true;
    if (event.type === "tool_call" || event.type === "eda_operation") status.eda = true;
    if (event.type === "patch_applied") status.patch = true;
    if (event.type === "verification_result" && event.payload.status === "passed") {
      status.verify = true;
    }
    if (event.type === "run_finished") status.report = true;
    if (event.type === "error" || (event.type === "tool_call" && event.payload.isError)) {
      status.errors += 1;
    }
  }
  return status;
}

export function DAG({ events }: { events: RunEvent[] }) {
  const status = useMemo(() => dagStatus(events), [events]);

  const nodes: Node[] = useMemo(() => {
    const defs = [
      { id: "start", label: "需求 / 契约", done: status.plan },
      { id: "eda", label: "EDA 会话与读取", done: status.eda },
      { id: "patch", label: "增量 patch", done: status.patch },
      { id: "verify", label: "V0–V3 验证", done: status.verify },
      { id: "report", label: "ECO / 证据", done: status.report }
    ];
    return defs.map((def, index) => ({
      id: def.id,
      position: { x: index * 210, y: index % 2 === 0 ? 0 : 46 },
      data: { label: def.label },
      style: {
        width: 160,
        borderRadius: 14,
        border: `1px solid ${def.done ? "#34d399" : "#334155"}`,
        background: def.done ? "rgba(52,211,153,.12)" : "rgba(15,23,42,.92)",
        color: "#e5e7eb",
        fontSize: 13,
        padding: 10,
        boxShadow: def.done ? "0 0 24px rgba(52,211,153,.16)" : "none"
      }
    }));
  }, [status]);

  const edges: Edge[] = useMemo(() => {
    const ids = ["start", "eda", "patch", "verify", "report"];
    const done = [status.plan, status.eda, status.patch, status.verify, status.report];
    return ids.slice(1).map((id, index) => ({
      id: `e-${index}`,
      source: ids[index],
      target: id,
      animated: done[index + 1],
      style: { stroke: done[index + 1] ? "#34d399" : "#475569" }
    }));
  }, [status]);

  return (
    <div className="dag-canvas">
      <ReactFlow nodes={nodes} edges={edges} fitView proOptions={{ hideAttribution: true }}>
        <Background gap={18} size={1} />
        <Controls showInteractive={false} />
      </ReactFlow>
      <div className="dag-legend">
        <span className="legend-dot done" /> 已完成
        <span className="legend-dot" /> 待执行
      </div>
    </div>
  );
}
