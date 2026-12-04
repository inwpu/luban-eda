import type {
  Contract,
  Summary,
  SummaryChange,
  SummaryComponent,
  SummaryDrc
} from "../api.ts";

export function ComponentTable({
  components,
  limit,
  showLocked = true
}: {
  components: SummaryComponent[];
  limit?: number;
  showLocked?: boolean;
}) {
  const rows = limit ? components.slice(0, limit) : components;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>位号</th>
            <th>器件</th>
            <th>值 / 型号</th>
            <th>引脚网络</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((component) => (
            <tr key={component.designator} className={component.locked ? "locked-row" : ""}>
              <td>
                <span className="ref">{component.designator}</span>
                {showLocked && component.locked && <span className="badge badge-warn">锁定</span>}
              </td>
              <td>{component.device || "—"}</td>
              <td>
                {component.changed ? (
                  <span>
                    <s>{component.value}</s> <span className="arrow">→</span>{" "}
                    <strong className="text-good">{component.changed}</strong>
                  </span>
                ) : (
                  component.value || "—"
                )}
              </td>
              <td className="mono">
                {component.pins
                  .filter((pin) => pin.net)
                  .map((pin) => `${pin.pin}:${pin.net}`)
                  .join(" · ") || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function NetPills({ nets, limit = 20 }: { nets: Record<string, string[]>; limit?: number }) {
  const entries = Object.entries(nets).slice(0, limit);
  if (entries.length === 0) return <div className="empty">没有网络数据</div>;
  return (
    <div className="net-grid">
      {entries.map(([net, pins]) => (
        <div key={net} className="net-chip">
          <span>{net}</span>
          <small>{pins.slice(0, 6).join(", ")}</small>
        </div>
      ))}
    </div>
  );
}

export function DrcList({ drc }: { drc: SummaryDrc | undefined }) {
  if (!drc) return <div className="empty">没有 DRC 数据</div>;
  return (
    <div className="drc-panel">
      <div className="drc-summary">
        <span className={drc.error > 0 ? "text-bad" : "text-good"}>{drc.error} error</span>
        <span className="text-warn">{drc.warning} warning</span>
      </div>
      {drc.items.length === 0 ? (
        <div className="empty">无违规项</div>
      ) : (
        <div className="drc-list">
          {drc.items.map((item, index) => (
            <div key={index} className={`drc-item ${item.type}`}>
              <div>
                <strong>{item.rule}</strong>
                <small>{item.type}</small>
              </div>
              <span>{item.primitives.join(", ")}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function DiffTable({ changes }: { changes: SummaryChange[] | undefined }) {
  if (!changes || changes.length === 0) return <div className="empty">无变更 diff</div>;
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>操作</th>
            <th>目标</th>
            <th>改前</th>
            <th>改后</th>
            <th>理由</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((change, index) => (
            <tr key={`${change.target}-${index}`}>
              <td className="mono">{change.op}</td>
              <td className="ref">{change.target}</td>
              <td>{change.before ?? "—"}</td>
              <td className="text-good">{change.after ?? "—"}</td>
              <td>{change.reason ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ContractView({ contract }: { contract: Contract | undefined }) {
  if (!contract) return <div className="empty">还没有契约</div>;
  const locked = contract.locked ?? {};
  return (
    <div className="contract-view">
      <div className="contract-head">
        <div>
          <div className="eyebrow">CHANGE CONTRACT</div>
          <h3>{contract.change_id ?? "ECO"}</h3>
          <p>{contract.request?.description ?? ""}</p>
        </div>
        <span className="badge badge-info">{contract.request?.type ?? "custom"}</span>
      </div>
      <div className="contract-grid">
        <div>
          <h4>锁定网络</h4>
          <div className="pill-row">
            {(locked.nets ?? []).map((net) => (
              <span key={net} className="pill warn">
                {net}
              </span>
            ))}
            {(locked.nets ?? []).length === 0 && <span className="muted">无</span>}
          </div>
        </div>
        <div>
          <h4>锁定器件</h4>
          <div className="pill-row">
            {(locked.components ?? []).map((ref) => (
              <span key={ref} className="pill warn">
                {ref}
              </span>
            ))}
            {(locked.components ?? []).length === 0 && <span className="muted">无</span>}
          </div>
        </div>
      </div>
      <h4>允许变更</h4>
      <div className="allowed-list">
        {(contract.allowed_changes ?? []).map((change, index) => (
          <div key={index} className="allowed-item">
            <span className="badge badge-info">{change.op}</span>
            <span className="mono">{ (change.targets ?? []).join(", ") || "—" }</span>
            <span className="muted">{change.reason ?? ""}</span>
          </div>
        ))}
      </div>
      <details className="raw-json">
        <summary>查看原始契约 JSON</summary>
        <pre>{JSON.stringify(contract, null, 2)}</pre>
      </details>
    </div>
  );
}

export function SummaryOverview({ summary }: { summary: Summary }) {
  return (
    <div className="summary-overview">
      <div className="summary-facts">
        <div>
          <small>工程</small>
          <strong>{summary.project}</strong>
        </div>
        <div>
          <small>Board</small>
          <strong>{summary.board}</strong>
        </div>
        <div>
          <small>Schematic / Page</small>
          <strong>
            {summary.schematic} / {summary.page}
          </strong>
        </div>
      </div>
    </div>
  );
}
