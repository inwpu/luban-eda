import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import type { CaseInfo, RunStatus } from "../api.ts";
import { statusLabel, statusTone } from "../api.ts";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Card({
  title,
  subtitle,
  action,
  children,
  className = ""
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`card ${className}`}>
      {(title || action) && (
        <div className="card-head">
          <div>
            {title && <div className="card-title">{title}</div>}
            {subtitle && <div className="card-sub">{subtitle}</div>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = ""
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: string;
}) {
  return (
    <div className={`stat ${tone}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export function Badge({
  tone = "muted",
  children
}: {
  tone?: "good" | "bad" | "warn" | "live" | "muted" | "info";
  children: ReactNode;
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function RunStatusBadge({ status }: { status: RunStatus | string }) {
  return <Badge tone={statusTone(status) as "good" | "bad" | "warn" | "live" | "muted"}>{statusLabel(status)}</Badge>;
}

export function Empty({
  title,
  description,
  action
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-mark">◇</div>
      <div className="empty-title">{title}</div>
      {description && <div className="empty-desc">{description}</div>}
      {action}
    </div>
  );
}

export function ErrorBox({ message }: { message: string }) {
  return <div className="error-box">{message}</div>;
}

export function Loading({ label = "加载中…" }: { label?: string }) {
  return (
    <div className="loading">
      <span className="spinner" />
      {label}
    </div>
  );
}

export function CaseCard({
  info,
  onRun
}: {
  info: CaseInfo;
  onRun?: () => void;
}) {
  const kind = info.id.includes("official")
    ? "官方"
    : info.id.includes("self-built")
      ? "自建"
      : "演示";
  return (
    <article className="case-card">
      <Link to={`/cases/${info.id}`} className="case-preview">
        {info.hasPreview ? (
          <img src={`/api/cases/${info.id}/preview`} alt={info.title} loading="lazy" />
        ) : (
          <div className="case-preview-placeholder">
            <span>DEMO</span>
            <small>差分包</small>
          </div>
        )}
        <span className="case-kind">{kind}</span>
      </Link>
      <div className="case-body">
        <Link to={`/cases/${info.id}`} className="case-title">
          {info.title}
        </Link>
        <div className="case-meta">
          <span>{info.componentCount} 器件</span>
          <span>{info.netCount} 网络</span>
          <span className={info.drcError > 0 ? "text-bad" : "text-good"}>
            DRC {info.drcError}E / {info.drcWarning}W
          </span>
          {info.hasPcb && <span className="text-good">PCB ✓</span>}
        </div>
        <div className="case-actions">
          <Link className="btn ghost small" to={`/cases/${info.id}`}>
            查看工程
          </Link>
          {onRun && (
            <button className="btn small" onClick={onRun}>
              用此案例运行
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

export function timeAgo(iso: string): string {
  const delta = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(delta)) return iso;
  if (delta < 60_000) return "刚刚";
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`;
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`;
  return `${Math.floor(delta / 86_400_000)} 天前`;
}
