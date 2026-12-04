import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, type Contract, type Summary } from "../api.ts";
import { useLive } from "../live.tsx";
import { ContractView, DiffTable, DrcList } from "../components/Panels.tsx";
import { ModelSettingsForm } from "../components/ModelSettingsForm.tsx";
import { Badge, Card, Empty, ErrorBox, PageHeader, Stat } from "../components/ui.tsx";

type Step = 1 | 2 | 3;

export function Workbench() {
  const { cases, modelConfig } = useLive();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const initial = params.get("case") ?? cases[0]?.id ?? "";
  const [step, setStep] = useState<Step>(initial ? 2 : 1);
  const [caseId, setCaseId] = useState(initial);
  const [summary, setSummary] = useState<Summary | undefined>();
  const [contract, setContract] = useState<Contract | undefined>();
  const [mode, setMode] = useState<"mock" | "live">("mock");
  const [task, setTask] = useState<"inspect" | "eco-sensor-output" | "eco-mcu-substitution" | "eco-connector-costdown" | "eco-industrial-input" | "router-from-scratch">("eco-sensor-output");
  const [requireApproval, setRequireApproval] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();

  useEffect(() => {
    if (!caseId && cases[0]) setCaseId(cases[0].id);
  }, [cases, caseId]);

  useEffect(() => {
    if (!caseId) return;
    setSummary(undefined);
    setContract(undefined);
    void api.summary(caseId).then(setSummary).catch(() => undefined);
    void api.contract(caseId).then(setContract).catch(() => undefined);
  }, [caseId]);

  const selected = useMemo(() => cases.find((item) => item.id === caseId), [cases, caseId]);
  const canEco = caseId === "case-self-built";
  const canMcu = caseId === "case-sensor-node";
  const canConnector = caseId === "case-usbc-16p";
  const canIndustrial = caseId === "case-connector-costdown";
  const canRouter = caseId === "case-router";

  useEffect(() => {
    if (!canEco && task === "eco-sensor-output") setTask("inspect");
    if (!canMcu && task === "eco-mcu-substitution") setTask("inspect");
    if (!canConnector && task === "eco-connector-costdown") setTask("inspect");
    if (!canIndustrial && task === "eco-industrial-input") setTask("inspect");
    if (!canRouter && task === "router-from-scratch") setTask("inspect");
  }, [canEco, canMcu, canConnector, canIndustrial, task]);

  const start = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const run = await api.startRun({
        caseId,
        mode,
        requireApproval,
        task
      });
      navigate(`/runs/${run.id}`);
    } catch (err) {
      setError(String(err));
    } finally {
      setBusy(false);
    }
  };

  const canLive = mode !== "live" || modelConfig.configured;

  return (
    <div className="page">
      <PageHeader
        eyebrow="WORKBENCH"
        title="新建改版运行"
        description="选择案例 → 审阅契约 → 选择模型与执行方式 → 启动。"
        actions={
          <div className="stepper">
            {([1, 2, 3] as Step[]).map((value) => (
              <button
                key={value}
                className={`step ${step === value ? "active" : ""} ${step > value ? "done" : ""}`}
                onClick={() => setStep(value)}
              >
                <span>{step > value ? "✓" : value}</span>
                {value === 1 ? "选择案例" : value === 2 ? "审阅契约" : "启动"}
              </button>
            ))}
          </div>
        }
      />

      {step === 1 && (
        <div className="case-grid">
          {cases.map((info) => (
            <button
              key={info.id}
              className={`select-card ${info.id === caseId ? "selected" : ""}`}
              onClick={() => {
                setCaseId(info.id);
                setStep(2);
              }}
            >
              <div className="select-card-top">
                <strong>{info.title}</strong>
                {info.id === caseId && <Badge tone="good">已选</Badge>}
              </div>
              <small>{info.id}</small>
              <div className="select-card-meta">
                <span>{info.componentCount} 器件</span>
                <span>{info.netCount} 网络</span>
                <span className={info.drcError ? "text-bad" : "text-good"}>
                  DRC {info.drcError}E / {info.drcWarning}W
                </span>
              </div>
            </button>
          ))}
          {cases.length === 0 && <Empty title="没有可用案例" description="先运行采集脚本。" />}
        </div>
      )}

      {step === 2 && (
        <div className="workbench-grid">
          <Card title="案例" subtitle={selected?.title}>
            {summary ? (
              <div className="wb-summary">
                <div className="stat-grid compact">
                  <Stat label="器件" value={String(summary.componentCount)} />
                  <Stat label="网络" value={String(summary.netCount)} />
                  <Stat label="DRC" value={`${summary.drc.error}E / ${summary.drc.warning}W`} tone={summary.drc.error ? "bad" : "good"} />
                </div>
                {selected?.hasPreview ? (
                  <img className="wb-preview" src={`/api/cases/${caseId}/preview`} alt={summary.title} />
                ) : (
                  <div className="wb-preview-placeholder">
                    <strong>DEMO</strong>
                    <small>演示案例没有工程 PNG</small>
                  </div>
                )}
                <div className="wb-actions">
                  <button className="btn ghost small" onClick={() => setStep(1)}>
                    换案例
                  </button>
                  <button className="btn small" onClick={() => setStep(3)}>
                    下一步：启动
                  </button>
                </div>
              </div>
            ) : (
              <Empty title="没有工程数据" description="该案例缺少 summary.json。" />
            )}
          </Card>

          <Card title="变更契约" subtitle="执行前必须审阅">
            <ContractView contract={contract} />
            <div className="wb-actions">
              <button className="btn ghost small" onClick={() => setStep(3)}>
                确认并继续
              </button>
            </div>
          </Card>

          <Card title="变更 diff" subtitle="契约允许项">
            <DiffTable changes={summary?.changes} />
          </Card>
          <Card title="DRC" subtitle="当前工程状态">
            <DrcList drc={summary?.drc} />
          </Card>
        </div>
      )}

      {step === 3 && (
        <div className="workbench-grid">
          <Card title="执行方式" subtitle={`案例：${selected?.title ?? caseId}`}>
            <div className="mode-grid">
              <button className={`mode-card ${mode === "mock" ? "selected" : ""}`} onClick={() => setMode("mock")}>
                <strong>演示运行</strong>
                <span>脚本化完整事件流，不需要模型 Key，适合 CI / UI 演示。</span>
              </button>
              <button className={`mode-card ${mode === "live" ? "selected" : ""}`} onClick={() => setMode("live")}>
                <strong>实时运行</strong>
                <span>用评审自己的 Key 启动 Pi + DeepSeek，真实调用 EDA CLI。</span>
              </button>
            </div>
            <div className="task-select">
              <div className="table-title">任务</div>
              <label className="task-option">
                <input
                  type="radio"
                  name="task"
                  checked={task === "inspect"}
                  onChange={() => setTask("inspect")}
                />
                <span>
                  <strong>只读巡检</strong>
                  <small>读取器件/网络，导出网表/BOM，跑 DRC；不写工程。</small>
                </span>
              </label>
              <label className={`task-option ${canEco ? "" : "disabled"}`}>
                <input
                  type="radio"
                  name="task"
                  disabled={!canEco}
                  checked={task === "eco-sensor-output"}
                  onChange={() => setTask("eco-sensor-output")}
                />
                <span>
                  <strong>真实改版：新增 AHT20 + MOSFET 输出</strong>
                  <small>
                    {canEco
                      ? "在自建板上新增温湿度传感器与低边输出，走契约、快照、写入、验证、回滚。"
                      : "仅 case-self-built 基线支持该改版任务。"}
                  </small>
                </span>
              </label>
              <label className={`task-option ${canMcu ? "" : "disabled"}`}>
                <input
                  type="radio"
                  name="task"
                  disabled={!canMcu}
                  checked={task === "eco-mcu-substitution"}
                  onChange={() => setTask("eco-mcu-substitution")}
                />
                <span>
                  <strong>主控国产替代：STM32F103 → GD32F303CCT6</strong>
                  <small>
                    {canMcu
                      ? "引脚兼容替换，保持全部网络不变；验证引脚级期望与 BOM 变更。"
                      : "仅 case-sensor-node 完整产品支持该任务。"}
                  </small>
                </span>
              </label>
              <label className={`task-option ${canConnector ? "" : "disabled"}`}>
                <input
                  type="radio"
                  name="task"
                  disabled={!canConnector}
                  checked={task === "eco-connector-costdown"}
                  onChange={() => setTask("eco-connector-costdown")}
                />
                <span>
                  <strong>降本替代：USB-C 16P → 6P 电源专用</strong>
                  <small>
                    {canConnector
                      ? "非 Pin-to-Pin 替换，重映射 VBUS/GND/CC1/CC2，验证 CC 配置与锁定网络。"
                      : "仅 case-usbc-16p 基线支持该任务。"}
                  </small>
                </span>
              </label>
              <label className={`task-option ${canIndustrial ? "" : "disabled"}`}>
                <input
                  type="radio"
                  name="task"
                  disabled={!canIndustrial}
                  checked={task === "eco-industrial-input"}
                  onChange={() => setTask("eco-industrial-input")}
                />
                <span>
                  <strong>工业输入变体：12–24V 端子 + LM2596 Buck</strong>
                  <small>
                    {canIndustrial
                      ? "移除 USB-C/CC，新增端子/保险丝/TVS/Buck，保留 3.3V LDO 与全部负载。"
                      : "仅 case-connector-costdown 完整产品支持该任务。"}
                  </small>
                </span>
              </label>
              <label className={`task-option ${canRouter ? "" : "disabled"}`}>
                <input
                  type="radio"
                  name="task"
                  disabled={!canRouter}
                  checked={task === "router-from-scratch"}
                  onChange={() => setTask("router-from-scratch")}
                />
                <span>
                  <strong>从零建板：OpenWrt MT7688 五口路由开发板</strong>
                  <small>
                    {canRouter
                      ? "空工程开始：39 器件、43 网络、160×100mm PCB、布线、3D 预览与制造文件。"
                      : "仅 case-router 支持该任务。"}
                  </small>
                </span>
              </label>
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={requireApproval}
                onChange={(event) => setRequireApproval(event.target.checked)}
              />
              运行前暂停，等待人工批准契约
            </label>
            {mode === "live" && !modelConfig.configured && (
              <div className="notice warn">先填写评审模型 Key，才能启动实时运行。</div>
            )}
            {error && <ErrorBox message={error} />}
            <div className="wb-actions">
              <button className="btn ghost" onClick={() => setStep(2)}>
                上一步
              </button>
              <button className="btn" disabled={busy || !canLive || !caseId} onClick={() => void start()}>
                {busy ? "启动中…" : requireApproval ? "创建并等待审批" : "立即运行"}
              </button>
            </div>
          </Card>

          <Card title="模型" subtitle="评审自带 Key">
            <ModelSettingsForm compact />
          </Card>

          <Card title="启动前检查" subtitle="本次运行将执行">
            <ul className="plain-list">
              <li>打开选中工程（headless）并读取拓扑。</li>
              <li>{mode === "live" ? "用评审 Key 驱动 Pi 1.7.0 + DeepSeek。" : "使用确定性脚本回放事件。"}</li>
              <li>{requireApproval ? "生成契约后停在 waiting_approval。" : "生成契约后立即继续。"}</li>
              <li>写入前快照；失败回滚；只关闭自己创建的会话。</li>
              <li>所有事件、产物与验证结果进入事件库。</li>
            </ul>
          </Card>
        </div>
      )}
    </div>
  );
}
