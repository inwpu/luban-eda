import { useEffect, useState } from "react";
import { api, type HealthReport } from "../api.ts";
import { useLive } from "../live.tsx";
import { ModelSettingsForm } from "../components/ModelSettingsForm.tsx";
import { Badge, Card, Loading, PageHeader } from "../components/ui.tsx";

export function Settings() {
  const { revision, modelConfig, wsState } = useLive();
  const [health, setHealth] = useState<HealthReport | undefined>();
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    void api
      .doctor()
      .then(setHealth)
      .catch(() => undefined)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [revision]);

  return (
    <div className="page">
      <PageHeader
        eyebrow="SETTINGS"
        title="设置与系统状态"
        description="评审 Key、运行时版本、EDA 桥接与运行模式。"
        actions={
          <button className="btn ghost" onClick={load}>
            刷新检查
          </button>
        }
      />

      <div className="settings-grid">
        <Card title="模型" subtitle="主接 DeepSeek，支持多供应商" className="span-2">
          <ModelSettingsForm />
          <div className="security-note">
            <strong>安全边界</strong>
            <p>
              这是本地演示服务，不要直接暴露到公网。公网部署必须加 HTTPS、访问认证与限流。
              评审 Key 在服务重启后清空，需要重新填写。
            </p>
          </div>
        </Card>

        <Card title="系统健康" subtitle="来自 /api/doctor">
          {loading && !health ? (
            <Loading />
          ) : (
            <div className="health-list">
              {(health?.checks ?? []).map((check) => (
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
        </Card>

        <Card title="运行时" subtitle="固定版本，便于复现">
          <div className="kv-list">
            <div>
              <span>Pi</span>
              <strong>1.7.0</strong>
            </div>
            <div>
              <span>Node</span>
              <strong>{health?.checks.find((check) => check.id === "node")?.detail ?? "—"}</strong>
            </div>
            <div>
              <span>JLCEDA Pro</span>
              <strong>{health?.checks.find((check) => check.id === "lceda")?.detail ?? "—"}</strong>
            </div>
            <div>
              <span>运行模式</span>
              <strong>{health?.checks.find((check) => check.id === "lceda-mode")?.detail ?? "—"}</strong>
            </div>
            <div>
              <span>WebSocket</span>
              <strong>{wsState}</strong>
            </div>
            <div>
              <span>评审 Key</span>
              <strong>
                {modelConfig.configured
                  ? `${modelConfig.provider} / ${modelConfig.model}`
                  : "未配置"}
              </strong>
            </div>
          </div>
        </Card>

        <Card title="数据与隐私" subtitle="开源仓库不包含的内容">
          <ul className="plain-list">
            <li>真实模型 Key 只存在服务端内存，按浏览器会话隔离。</li>
            <li>Key 不写入 SQLite、不写入日志、不返回给浏览器。</li>
            <li>仓库只有 `.env.example`，所有真实 Key 都在本地 `.env.local`。</li>
            <li>官方 `.eprj2` 二进制不提交，使用采集脚本从客户端示例目录生成。</li>
            <li>运行事件、产物与案例数据保存在本地 `data/`、`artifacts/`。</li>
          </ul>
        </Card>
      </div>
    </div>
  );
}
