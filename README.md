# 鲁班 Luban — 验证门控的板级工程改版智能体

> 在工程师已经验证过的嘉立创EDA专业版 `.eprj3` 工程上，做最小、可证明、可回滚的增量改版。
>
> 赛道：嘉立创EDA AI 驱动硬件开发工具生态热身赛 · AI Agent 赛道
>
> 标签：`#嘉立创EDA AI生态热身赛`

---

## 这是什么

鲁班不是“从一句话生成一张新原理图”。它解决的是一条更真实、更高频的工程链路：

1. 读取现有 `.eprj3` 工程的拓扑、网表、BOM 和约束；
2. 把改版需求变成一份**可执行变更契约**（改什么、锁什么、验收什么）；
3. 通过嘉立创EDA CLI 的 Source API 执行**最小增量 patch**；
4. 等待落盘/画布屏障，重新导出网表与 BOM；
5. 跑 **V0–V3 分层验证**：格式 → ERC/DRC → 网表/BOM 语义 diff → 手册派生电气不变量；
6. 在 **Web 控制台**实时展示 DAG、工具调用、diff、验证结果；
7. 输出可复核的 **ECO 报告**与证据哈希；
8. 失败自动回滚，关键写入需要人工批准。

## 为什么不是换壳

2026 年的板级 AI 工作（HWE-Bench、PCBSchemaGen、ChatSCH）主要解决“从零生成”；RTL 层的增量改版（IncreRTL、Spec-driven Hardware Evolution）已经有人做，但**板级 `.eprj3` 的增量改版 + 约束保持 + 可验证性仍是空白**。鲁班的切入点是：

- **可执行变更契约**：没有契约不允许写工程；
- **分层验证阶梯**：不假装 ERC/DRC 等于电气正确，明确每层能证明什么、不能证明什么；
- **最小语义变更**：只改契约允许的东西，锁定项 0 改动；
- **工具接地证据**：每个结论绑定 CLI JSON、产物路径和 SHA-256；
- **实时人机协同**：DAG、日志、diff、审批、回滚都在 Web 控制台里。

## 快速开始

### 环境

- Node.js >= 22
- 嘉立创EDA专业版桌面客户端 Linux 4.1.123（或本机 macOS 版）
- Pi 1.7.0
- DeepSeek API Key

### 安装

```bash
npm install
cp .env.example .env.local     # 填入 DEEPSEEK_API_KEY，不要提交
npm run build:web
npm run dev:server              # http://127.0.0.1:4390
```

开发前端：

```bash
npm run dev:web                 # http://127.0.0.1:4311
```

### 自检

```bash
npm run doctor                  # node / pi / lceda / deepseek / workspace
npm run self-test               # 真实 EDA 无头 open → invoke → close
npm test                        # 契约 + EDA 单元测试
```

### 启动一次演示

浏览器打开 `http://127.0.0.1:4390`：

- **演示运行**：mock 模式，完整事件流，不需要模型 Key；
- **演示（含审批）**：在写入前暂停，可批准/拒绝/终止；
- **DeepSeek 冒烟**：真实模型 + 真实 EDA CLI，只读探测。

CLI：

```bash
npx tsx bin/luban.ts run --case case-01
npx tsx bin/luban.ts run --case case-01 --live
```

## 架构

```text
Browser (React + React Flow)
   │ WebSocket / REST
Fastify Server ── SQLite (runs / events / artifacts / approvals)
   │
Pi 1.7.0 RPC ── DeepSeek（主模型，可扩展）
   │ tools
Pi Extension: eda_* / eco_* 
   │
嘉立创EDA CLI 4.1.123（Docker + Xvfb 无头）
   │
.eprj3 + netlist/BOM/ERC/ECO artifacts
```

## 目录

| 路径 | 说明 |
| --- | --- |
| `apps/server` | Fastify + WebSocket + SQLite 事件库 |
| `apps/web` | React 控制台（DAG / 事件 / 验证阶梯） |
| `packages/contracts` | Zod schema：契约 / patch / 事件 |
| `packages/eda` | EDA CLI 封装 |
| `packages/pi-luban` | Pi 扩展 + Skills + Prompts |
| `fixtures` | 测试案例与契约 |
| `docker` | Ubuntu 24.04 + lceda + Pi 1.7.0 |
| `tests` | 单元 / E2E |

## 测试案例

| 案例 | 内容 | 预期 |
| --- | --- | --- |
| case-01 | 12V → 24V 电源改版 | 锁定项 0 改动，ERC 0 新增 error，BOM delta 符合预期 |
| case-02 | STM32F103 → GD32F303 | 引脚映射正确，锁定网络不变 |
| case-03 | USB-C 连接器降本替代 | USB 拓扑不变，CC 配置正确，成本下降 |

> M0 阶段 case-01 使用占位工程；真实 `.eprj3` 在 M1 替换。

## 模型

- 主模型：DeepSeek（`DEEPSEEK_API_KEY`，默认 `deepseek-flash`，复杂规划可切 `deepseek-v4-pro`）；
- 通过 Pi 的 provider 配置切换；Web/CLI 复用同一配置；
- 预留 OpenAI-compatible 接口，可接 OpenAI / Anthropic / Gemini / Qwen / 本地 vLLM / Ollama；
- 模型名、版本、参数、耗时、成本写入运行记录，便于横向复现。

### 配置 DeepSeek provider

Pi 的 provider 名称必须与 `pi --list-models` 输出一致。先确认：

```bash
pi --list-models | grep -i deepseek
```

然后在 `.env.local` 中设置：

```bash
LUBAN_PI_PROVIDER=<provider-name>
LUBAN_PI_MODEL=<model-id>
```

如果使用 Pi 的自定义 provider，请确保 `~/.pi/agent/models.json` 中已配置
`baseUrl`、`api`、`apiKey`。不要把 `models.json` 或真实 Key 提交到仓库。

## 安全与合规

- API Key 只放在 `.env.local`，`.gitignore` 排除；
- 所有写操作只允许在工程根目录内；
- 写入前快照，失败回滚；
- 只关闭 CLI 自己创建的会话；
- 仓库不包含任何本地推演工具或第三方二进制；
- lceda 二进制不提交，Docker 构建时从官方渠道获取。

## 许可证

Apache-2.0
