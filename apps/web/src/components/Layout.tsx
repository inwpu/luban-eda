import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useLive } from "../live.tsx";

const NAV = [
  { to: "/", label: "概览", icon: "◈", end: true },
  { to: "/cases", label: "案例", icon: "▦" },
  { to: "/runs", label: "运行", icon: "▶" },
  { to: "/workbench", label: "工作台", icon: "✦" },
  { to: "/settings", label: "设置", icon: "⚙" }
];

export function Layout() {
  const { wsState, modelConfig, runs } = useLive();
  const location = useLocation();
  const activeRuns = runs.filter((run) =>
    ["running", "queued", "waiting_approval"].includes(run.status)
  ).length;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">L</div>
          <div>
            <div className="brand-title">Luban EDA</div>
            <div className="brand-sub">验证门控的板级改版</div>
          </div>
        </div>

        <nav className="nav">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
            >
              <span className="nav-icon">{item.icon}</span>
              <span>{item.label}</span>
              {item.to === "/runs" && activeRuns > 0 && (
                <span className="nav-count">{activeRuns}</span>
              )}
            </NavLink>
          ))}
        </nav>

        <div className="sidebar-card">
          <div className="sidebar-card-title">系统状态</div>
          <div className="status-line">
            <span className={`status-dot ${wsState === "open" ? "good" : "bad"}`} />
            WebSocket {wsState}
          </div>
          <div className="status-line">
            <span className={`status-dot ${modelConfig.configured ? "good" : "warn"}`} />
            模型 Key {modelConfig.configured ? modelConfig.provider : "未配置"}
          </div>
          <div className="status-line">
            <span className="status-dot good" />
            Pi 1.7.0
          </div>
        </div>

        <div className="sidebar-footer">
          <span>Luban v0.1.0</span>
          <span>{location.pathname}</span>
        </div>
      </aside>

      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
