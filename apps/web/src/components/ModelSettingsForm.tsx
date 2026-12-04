import { useState } from "react";
import { api } from "../api.ts";
import { useLive } from "../live.tsx";
import { ErrorBox } from "./ui.tsx";

const PROVIDERS = [
  { value: "deepseek", label: "DeepSeek" },
  { value: "openai", label: "OpenAI" },
  { value: "anthropic", label: "Anthropic" },
  { value: "gemini", label: "Google Gemini" },
  { value: "custom", label: "自定义 OpenAI-compatible" }
];

export function ModelSettingsForm({ compact = false }: { compact?: boolean }) {
  const { modelConfig, refreshModelConfig } = useLive();
  const [provider, setProvider] = useState(modelConfig.provider ?? "deepseek");
  const [model, setModel] = useState(modelConfig.model ?? "deepseek-flash");
  const [apiKey, setApiKey] = useState("");
  const [baseUrl, setBaseUrl] = useState(modelConfig.baseUrl ?? "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | undefined>();
  const [error, setError] = useState<string | undefined>();

  const save = async () => {
    setBusy(true);
    setError(undefined);
    setMessage(undefined);
    try {
      await api.saveModelConfig({
        provider,
        model,
        apiKey,
        baseUrl: baseUrl || undefined
      });
      await refreshModelConfig();
      setApiKey("");
      setMessage("已保存到服务端内存，仅当前浏览器会话可用。");
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    await api.clearModelConfig();
    await refreshModelConfig();
    setMessage("已清除。");
  };

  return (
    <div className={`model-form ${compact ? "compact" : ""}`}>
      {!compact && (
        <div className="model-form-head">
          <div>
            <h3>评审模型 Key</h3>
            <p>Key 只保存在服务端内存，按浏览器会话隔离；不写数据库、不写日志、不进仓库。</p>
          </div>
          {modelConfig.configured && (
            <span className="badge badge-good">
              {modelConfig.provider} / {modelConfig.model} · {modelConfig.keyHint}
            </span>
          )}
        </div>
      )}

      <div className="form-grid">
        <label>
          供应商
          <select value={provider} onChange={(event) => setProvider(event.target.value)}>
            {PROVIDERS.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          模型 ID
          <input value={model} onChange={(event) => setModel(event.target.value)} placeholder="deepseek-flash" />
        </label>
        {provider === "custom" && (
          <label className="span-2">
            Base URL
            <input
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.example.com/v1"
            />
          </label>
        )}
        <label className="span-2">
          API Key
          <input
            type="password"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
            placeholder="sk-..."
            autoComplete="off"
          />
        </label>
      </div>

      <div className="form-actions">
        <button className="btn" disabled={busy || !apiKey || !model || !provider} onClick={() => void save()}>
          {busy ? "保存中…" : "保存并用于本次测试"}
        </button>
        <button className="btn ghost" onClick={() => void clear()}>
          清除我的 Key
        </button>
        {modelConfig.configured && (
          <span className="muted">当前已配置 {modelConfig.provider} / {modelConfig.model}</span>
        )}
      </div>
      {message && <div className="success-box">{message}</div>}
      {error && <ErrorBox message={error} />}
    </div>
  );
}
