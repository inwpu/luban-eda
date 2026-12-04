import { useEffect, useMemo, useRef, useState } from "react";
import type { RunEvent } from "../api.ts";

type Filter = "all" | "tool" | "verify" | "patch" | "text";

export function EventStream({ events, height = 360 }: { events: RunEvent[]; height?: number }) {
  const [filter, setFilter] = useState<Filter>("tool");
  const boxRef = useRef<HTMLDivElement>(null);

  const filtered = useMemo(() => {
    return events.filter((event) => {
      if (filter === "tool") return event.type === "tool_call" || event.type === "eda_operation";
      if (filter === "verify") return event.type.startsWith("verification");
      if (filter === "patch") return event.type.startsWith("patch");
      if (filter === "text") return event.type === "assistant_text";
      return true;
    });
  }, [events, filter]);

  useEffect(() => {
    const box = boxRef.current;
    if (box) box.scrollTop = box.scrollHeight;
  }, [filtered.length]);

  return (
    <div className="event-stream">
      <div className="stream-toolbar">
        {(
          [
            ["all", "全部"],
            ["tool", "工具"],
            ["verify", "验证"],
            ["patch", "变更"],
            ["text", "文本"]
          ] as Array<[Filter, string]>
        ).map(([value, label]) => (
          <button
            key={value}
            className={`chip ${filter === value ? "active" : ""}`}
            onClick={() => setFilter(value)}
          >
            {label}
          </button>
        ))}
        <span className="stream-count">{filtered.length} 条</span>
      </div>
      <div className="event-list" ref={boxRef} style={{ height }}>
        {filtered.length === 0 && <div className="empty">暂无事件</div>}
        {filtered.map((event) => (
          <div key={`${event.runId}-${event.seq}`} className={`event-row ${event.type}`}>
            <span className="event-seq">#{event.seq}</span>
            <span className="event-time">{new Date(event.ts).toLocaleTimeString("zh-CN", { hour12: false })}</span>
            <span className="event-type">{event.type}</span>
            <span className="event-payload">{summarize(event)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function summarize(event: RunEvent): string {
  const payload = event.payload;
  if (event.type === "tool_call") {
    const phase = payload.phase ?? "";
    const name = String(payload.toolName ?? "");
    const args = (payload.args ?? {}) as Record<string, unknown>;
    if (phase === "start") {
      if (name === "eco_add_component") {
        return `+ ${String(args.designator ?? "?")} (${String(args.deviceName ?? "?")})`;
      }
      if (name === "eco_connect_net") {
        return `~ ${String(args.net ?? "?")}`;
      }
      if (name === "eco_verify") return "verify ECO";
      if (name === "eco_export") return `export ${String(args.prefix ?? "")}`;
      return `→ ${name}`;
    }
    if (phase === "end") return `← ${name} ${payload.isError ? "ERROR" : "ok"}`;
    return name;
  }
  if (event.type === "verification_result") {
    return `${payload.level ?? ""} ${payload.name ?? ""} ${payload.status ?? ""}`;
  }
  if (event.type === "patch_proposed" || event.type === "patch_applied") {
    const patch = payload.patch as Record<string, unknown> | undefined;
    return patch ? `${patch.op} ${patch.target}` : "";
  }
  if (event.type === "plan_created") {
    const contract = payload.contract as Record<string, unknown> | undefined;
    return contract ? String(contract.change_id ?? "") : "";
  }
  if (event.type === "approval_required") {
    return String(payload.decision ?? payload.reason ?? "");
  }
  if (event.type === "rollback_completed") {
    return payload.clean === false
      ? `回滚后有差异 · ${String(payload.projectDir ?? "")}`
      : `已回滚到快照 · ${String(payload.projectDir ?? "")}`;
  }
  const text = JSON.stringify(payload);
  return text.length > 180 ? `${text.slice(0, 180)}…` : text;
}
