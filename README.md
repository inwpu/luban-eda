# 鲁班 Luban — 验证门控的板级工程改版智能体

> 在工程师已经验证过的嘉立创EDA专业版 `.eprj3` 工程上，做最小、可证明、可回滚的增量改版。
>
> 赛道：嘉立创EDA AI 驱动硬件开发工具生态热身赛 · AI Agent 赛道
>
> 标签：`#嘉立创EDA AI生态热身赛`

> **项目进度 / 验收状态**：[STATUS.md](STATUS.md)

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

![概览：运行统计、系统健康、最近运行与案例](docs/demo.png)

**真实 ECO 运行**：Agent 在 25 器件基线上新增 AHT20 传感器 + MOSFET 输出，
13 个 patch、32 器件、18 网络，`eco_verify` 通过。

![运行详情：真实 ECO](docs/demo-run.png)

**ECO 后的完整产品**：USB-C 环境监测节点（AHT20 + AO3400 输出），
真实网表/BOM/PNG/DRC，并已完成 **PCB 布局/布线/制造文件**。

![案例详情：完整产品](docs/demo-case.png)

**PCB**：80 × 60 mm、2 层、32 封装、290 走线、23 过孔、DRC 0 违规；
Gerber / Pick-and-Place / BOM / PDF 可下载。详见 [docs/PCB.md](docs/PCB.md)。

![PCB 布局与制造文件](docs/demo-pcb.png)

**工作台**：选择基线案例 → 审阅 ECO 契约 → 选择模型/任务 → 启动。

![工作台](docs/demo-workbench.png)

基线工程（25 器件 / 16 网络）：

![基线工程](docs/demo-baseline.png)

## 真实 ECO 演示：开发板 → 环境监测节点

`case-self-built` 是一块 25 器件的 USB-C STM32F103 开发板。Agent 执行
`task=eco-sensor-output` 后，把它升级为可用的环境监测节点：

| 新增 | 器件 | 作用 |
| --- | --- | --- |
| U4 | AHT20 | I2C 温湿度传感器 |
| C9 | 100nF | AHT20 去耦 |
| Q1 | AO3400 | 低边 MOSFET 输出 |
| R9 / R10 | 100Ω / 10k | 栅极串联与下拉 |
| D4 | 1N4148 | 感性负载续流 |
| J4 | 5.08mm 2P | 风扇/继电器端子 |

Agent 的实际动作序列：

```text
eco_parse_project → eco_snapshot → eco_export(before)
→ eco_add_component × 7
→ eco_connect_net × 6（3V3 / GND / I2C_SCL / I2C_SDA / FAN_GATE / LOAD_NEG）
→ eco_export(after) → eco_verify
```

验证结果：

- 器件：25 → **32**
- 网络：16 → **18**
- 变更网络：`3V3`、`GND`、`I2C_SCL`、`I2C_SDA`、`FAN_GATE`、`LOAD_NEG`
- 意外变更：**0**
- DRC：**0 error**
- 锁定器件/网络缺失：**0**
- 产物：before/after 网表、BOM、PNG、DRC、ECO.md

结果工程见 `fixtures/case-sensor-node/`。

验证体系与故障注入（SDA/SCL 接反、锁定器件删除、意外网络、DRC error）
见 [docs/VERIFICATION.md](docs/VERIFICATION.md)；当前单元测试 **13/13** 通过。

## 案例 B：主控国产替代（STM32F103 → GD32F303CCT6）

Agent 在完整产品 `case-sensor-node` 上执行：

```text
eco_snapshot → eco_export(before)
→ eco_replace_component U2 GD32F303CCT6
→ eco_export(after) → eco_verify
```

结果：

- 封装：LQFP-48，Pin-to-Pin；
- 网络变化：**0**；
- 器件数：32 不变；
- 原理图 DRC：0 error；
- PCB 重新导入后：**289 走线 / 23 过孔 / DRC 0 违规**；
- BOM：U2 变为 GD32F303CCT6（兆易创新，LCSC C116151）；
- V3 引脚级期望：I2C_SCL/I2C_SDA/FAN_GATE/LOAD_NEG 引脚集合全部匹配。

结果工程见 `fixtures/case-mcu-substitution/`。

![案例 B：STM32F103 → GD32F303CCT6](docs/demo-mcu.png)

## 案例 C：USB-C 16P → 6P 降本替代

Agent 在 `case-usbc-16p` 基线上执行：

```text
eco_remove_component J1
→ eco_add_component J1 USB-TYPE-C6P
→ eco_connect_net USB_5V / GND / CC1 / CC2
→ eco_export before/after → eco_verify
```

结果：

- 16P（20 pin）→ 6P（7 pin），**引脚 -13**；
- 非 Pin-to-Pin：VBUS/GND 重新映射；
- CC1/CC2 保持 2×5.1k 下拉；
- 器件数 32 不变；
- V2 netlist diff：仅 `GND`、`USB_5V` 引脚集合变化，0 意外网络；
- V3 引脚级：CC1/CC2/USB_5V 期望集合全部匹配；
- 原理图 DRC 0 error；
- PCB 复用已验证 6P 布局：290 走线 / 23 过孔 / DRC 0。

结果工程见 `fixtures/case-connector-costdown/`。

![案例 C：USB-C 16P → 6P 降本](docs/demo-costdown.png)

## 工业输入变体：12–24V 端子 + LM2596 Buck

Agent 在 6P 产品上执行：

```text
移除 J1/R7/R8（USB-C + CC）
→ 新增 J5/F1/D5/U5/L1/D7/C10/C11/C12/R11/R12
→ 连接 VIN_24V / VIN_FUSED / BUCK_SW / BUCK_FB / USB_5V / GND
→ eco_verify
```

结果：

- 器件：32 → **40**；
- 网络：18 → **20**；
- 输入：2P 5.08mm 端子 + 0.2A 保险丝 + SMBJ24A TVS；
- Buck：LM2596S-ADJ，33uH + SS34 + 100uF/50V + 220uF/16V；
- 5V 反馈：10k / 3.24k（Vref 1.23V）；
- 保留 AMS1117-3.3、STM32、AHT20、MOSFET 输出、SWD/I2C；
- 0 意外网络，0 DRC error；
- 引脚级：VIN_24V、BUCK_SW、BUCK_FB、USB_5V 等全部匹配；
- PCB：120×80mm、2 层，按功能分区手工布局（左侧电源链、中心 MCU、右侧接口与负载），336 走线 / 20 过孔 / DRC 0；
- Gerber / Pick-and-Place / BOM / PDF 已导出。

结果工程见 `fixtures/case-industrial-node/`，PCB 产物见 `fixtures/case-industrial-node/pcb/`。

![工业输入板 PCB](fixtures/case-industrial-node/pcb/preview.png)

## 从零建板：OpenWrt MT7688 五口路由开发板

前面的案例都是改版。这个案例让智能体**从空工程开始**，独立完成一块可运行 OpenWrt 的路由器开发板。

智能体拿到的只有一份设计规格（`designs/luban-router.json`），没有任何现成工程：

- 主控：MT7688 核心板 L107（LCC-61，内置 5 口 10/100 PHY、USB 2.0、2.4G WiFi、UART）；
- 网络：5× RJ45（HR911105A 带变压器）、USB-A、UART/I2C 排针、复位/WPS 按键、电源/系统/5×链路 LED；
- 电源：12V DC 输入 → 保险丝/TVS → LM2596 5V → AMS1117 3.3V；
- 板卡：160×100mm、2 层。

智能体通过 `board_*` 工具执行：

1. `board_create_project` 创建工程与板子；
2. `board_add_parts` 按立创料号放置 **39 个器件**；
3. `board_label_nets` 为 **43 个网络**打标签（5 组以太网差分、USB、UART、I2C、电源）；
4. `board_export_netlist` 导出并校验 39 器件 / 43 网络；
5. `board_sync_pcb` 导入、按功能分区布局；
6. `board_route_pcb` 自动布线：**567 走线 / 63 过孔**；
7. `board_export_pcb` 导出 Gerber、坐标、BOM、PDF、STEP；
8. `board_3d_preview` 打开嘉立创 3D 预览。

结果工程见 `fixtures/case-router/`（含真实工程、网表、制造文件、OBJ 与 STEP）。

![路由板 3D](docs/demo-router-3d.png)

> 真实运行中，智能体在校验网表时发现设计规格漏连了系统 LED 的阳极
> （`SYS_LED` 只有 `U1.39` 与 `R2.2`，缺 `D2.1`），并指出 USB 连接器焊盘越过板框。
> 两项都已回写到设计规格与布局。这是“验证门控”在从零建板场景里的直接价值。

## 复杂载板压力验证：CM5 工业边缘网关

从零构建的 145 器件载板（`designs/cm5-carrier.json`），接口取 2026 主流标准：USB3.0×2、PCIe 2.0 x1、2.5GbE、HDMI 2.0×2、MIPI DSI/CSI、CAN FD、RS-485、USB-C PD。

- 原理图：145 器件 / 151 网络 / **30 对差分**（PCIe/USB3/HDMI/MIPI/MDI）；
- 电源时序：5V → 3V3 → 1V8 → 0V9；PD、载板 EEPROM、RTC、风扇、监控；
- 故障注入：差分极性、差分对交换、MDI 线序、分压、耐压、上拉、时序、缺失网络、引脚不平衡、意外网络、器件数等 **12 类，12/12 被拦截**；
- PCB：160×100mm、4 层、145 封装导入、自动布局完成；自动布线器长跑 4 小时后低速组仍只有 48% 进度（如实记录为工具边界），手工差分布线工具演示 6 条；Gerber/坐标/BOM/PDF 与 STEP/OBJ 已导出；
- 细节与边界见 [`docs/STRESS.md`](docs/STRESS.md)。

对照实验：同接口的 76 器件 / 4 层版本（`fixtures/case-cm5-lite`）同样在 4 小时后未完成自动布线，说明瓶颈是 4 层布线器实现，而不是器件数；2 层 80×60 板（39–40 器件）仍可 25 分钟内完整布通。

| 检查 | 示例失败定位 |
| --- | --- |
| 差分极性 | `USB3_0_TX_N: expected [J2.40, J8.8], got [J2.42, J8.8]` |
| 分压 | `divider: 3V3 buck — vout 2.502V vs expected 3.3V (24.18%)` |
| 耐压 | `max voltage: C1 — 3V3=3.3V vs C1 max 1.6V` |
| 时序 | `power: order — actual 5V -> 1V8 -> 3V3 vs expected 5V -> 3V3 -> 1V8` |

## 中断与回滚

ECO 运行可以随时中止，服务端按以下顺序收尾：

1. 终止 Pi 子进程和当前步骤；
2. 关闭该运行打开的 EDA 会话（避免旧会话指向被替换的工程目录）；
3. 用 `eco_snapshot` 的快照替换工程目录；
4. 对快照与恢复后的工程逐文件做 SHA-256 比对，发出 `rollback_completed` 事件；
5. 有差异（半成品、多余文件）时把事件标记为 `clean=false` 并追加错误详情。

实测（DeepSeek，工业输入案例）：

```text
live 运行 → eco_snapshot
→ 注入半成品 half-written.eco.tmp
→ abort
→ editor_closed (closed=true)
→ rollback_completed (clean=true, mismatched=[], extra=[])
→ 半成品文件已清除
→ 重新运行 inspect：passed
```

单元测试 `apps/server/test/rollback.test.ts` 覆盖快照恢复、差异检测、多余文件检测，以及缺失快照时拒绝删除工程。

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

### Docker（Ubuntu 24.04 + Xvfb）

镜像内包含 Node 22、Pi 1.7.0、嘉立创EDA CLI 4.1.123 与 Xvfb；lceda 二进制不随仓库分发，构建时从官方渠道下载：

```bash
docker build -f docker/Dockerfile \
  --build-arg LCEDA_ZIP_URL="https://<official>/lceda-pro-linux-x64-4.1.123.zip" \
  -t luban-eda:0.1.0 .

docker run -d --name luban -p 4390:4390 \
  -e DEEPSEEK_API_KEY="$DEEPSEEK_API_KEY" luban-eda:0.1.0
```

容器内服务默认监听 `0.0.0.0`（`LUBAN_HOST` 可覆盖），只用 `-p` 显式发布端口。已实测：镜像构建通过；容器内 live 只读巡检 `passed`（125 个事件，真实打开工程并导出网表/BOM/PNG/DRC）。

### 自检

```bash
npm run doctor                  # node / pi / lceda / deepseek / workspace
npm run self-test               # 真实 EDA 无头 open → invoke → close
npm test                        # 契约 + EDA 单元测试
```

### Web 控制台

浏览器打开 `http://127.0.0.1:4390`。页面按职责拆分，不再把所有功能堆在一页：

| 页面 | 内容 |
| --- | --- |
| **概览** | 运行总数、通过率、平均耗时、案例数；系统健康；最近运行；案例卡片 |
| **案例** | 官方 / 自建 / 演示工程；原理图 PNG、器件、网络、DRC、可下载产物、契约 |
| **运行** | 全部运行记录；按状态/模式筛选；搜索 run id / case / model；进入运行对比 |
| **运行详情** | 实时 DAG、工具事件、Agent Markdown 输出、验证阶梯、变更契约、产物、审批 |
| **运行对比** | 任意两次运行并排：状态、模型、耗时、验证通过/失败、变更数、产物数、错误数 |
| **工作台** | 选择案例 → 审阅契约 → 选择 mock/实时 → 配置评审 Key → 启动 |
| **设置** | 评审 Key、系统健康、运行时版本、数据与隐私边界 |

关键交互：

- **工程效果**：真实原理图 PNG、器件/网络表、DRC、变更 diff；
- **演示运行**：mock 模式，完整事件流，不需要模型 Key；
- **演示（含审批）**：生成契约后暂停，批准/拒绝/终止后才继续；
- **用我的 Key 运行**：评审在前端填写自己的 provider / model / API Key，
  Key 只存在服务端内存（按浏览器会话隔离），不写数据库、不写日志、不进仓库。

CLI：

```bash
npx tsx bin/luban.ts doctor                     # 环境自检
npx tsx bin/luban.ts validate --case case-router # 契约/网表/summary/DRC 一致性
npx tsx bin/luban.ts plan --case case-router     # 只读规划：锁定项 + 允许变更
npx tsx bin/luban.ts verify --before a.json --after b.json --case case-industrial-node \
  --electrical electrical.json                   # V0–V3 复核（含手册约束）
npx tsx bin/luban.ts report --case case-router   # 从事件库生成 ECO 报告
npx tsx bin/luban.ts run --case case-01
npx tsx bin/luban.ts run --case case-01 --live
npx tsx bin/luban.ts test --mock                 # 3 个主案例 mock 回归
npx tsx bin/luban.ts bench --cases case-self-built,case-sensor-node  # result.json + JUnit
```

### MCP Server

`bin/luban.ts mcp` 在 stdio 上启动 MCP Server，可被 Claude Code、Codex、Trae 等任意 MCP 宿主调用。宿主提供模型，鲁班只提供 EDA 与验证工具：

| 工具 | 作用 |
| --- | --- |
| `luban_list_cases` | 列出本地已采集案例（器件/网络/PCB 统计） |
| `luban_verify_eco` | 对 before/after 网表跑 V0–V3 校验（含引脚级期望） |
| `luban_open_project` | 无头打开 `.eprj3`，返回 session id 与板/原理图 |
| `luban_export` | 导出网表 / BOM / 原理图 PNG / DRC 到 `workspace/mcp-export` |
| `luban_snapshot` | 写入前快照工程目录 |
| `luban_rollback` | 从快照恢复工程目录 |

Claude Code 配置示例（`.mcp.json`）：

```json
{
  "mcpServers": {
    "luban-eda": {
      "command": "npx",
      "args": ["tsx", "/path/to/luban-eda/bin/luban.ts", "mcp"]
    }
  }
}
```

实测：MCP 客户端列出 6 个工具；`luban_open_project` 打开工业输入工程返回 `Board2 / Schematic2 / PCB2`；`luban_export` 导出 110,275 字节网表；`luban_verify_eco` 能检出引脚交换（2 处不匹配）。

### 评审用自己的模型 Key

点击左侧 **模型设置**（或工程效果区 **填写我的 Key**）：

| 字段 | 示例 |
| --- | --- |
| 供应商 | `deepseek` / `openai` / `anthropic` / `gemini` / 自定义 OpenAI-compatible |
| 模型 ID | `deepseek-flash` |
| API Key | 评审自己的 Key |
| Base URL | 仅自定义 provider 需要 |

保存后点击 **用我的 Key 运行**，服务端会：

1. 生成变更契约并停在 `waiting_approval`；
2. 评审在页面点击 **批准执行**；
3. 用评审的 Key 启动 Pi RPC，先做 `eda_detect / eda_doctor / eda_mode`，
   再**真实打开选中的工程**，读取器件/网络，导出网表与 BOM，运行 `SCH_Drc.check`，
   最后关闭会话；全程只读，不修改任何文件；
4. 全程可在 Web 控制台看到 DAG、工具调用、模型输出和验证阶梯。

Key 不会出现在事件流、SQLite、日志或返回给浏览器的 JSON 中（只返回 `sk-e…9574` 形式的掩码）。

完整的模型矩阵与各厂商配置见 [`docs/MODELS.md`](docs/MODELS.md)：DeepSeek 为已实测主模型；OpenAI / Anthropic / Gemini / Qwen / GLM 通过 Pi provider 或自定义 `baseUrl` 接入，评审填入自己的 Key 即可复现同一条流水线。

> 安全提示：这是本地演示服务，不要直接暴露到公网。若部署到公网，必须加 HTTPS、
> 访问认证与限流；评审 Key 在服务重启后会清空，需要重新填写。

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
| `designs/` | 从零建板的设计规格（器件/网络/PCB 坐标） |
| `apps/server/src/mcp.ts` | MCP Server（6 个工具） |
| `packages/eda` | EDA CLI 封装 |
| `packages/pi-luban` | Pi 扩展 + Skills + Prompts |
| `fixtures` | 测试案例、真实网表/BOM/PNG/DRC、PCB/Gerber、契约 |
| `scripts/capture-case.ts` | 从本地 `.eprj3/.eprj2` 采集 Web 展示数据 |
| `docker` | Ubuntu 24.04 + lceda + Pi 1.7.0 |
| `tests` | 单元 / E2E |

## 测试案例

| 案例 | 来源 | 内容 | 已采集效果 |
| --- | --- | --- | --- |
| `case-official` | 客户端官方示例 | 波形产生与变换（33 器件 / 16 网络） | 网表、BOM、PNG、DRC 0 error / 1 warning |
| `case-self-built` | 本仓库脚本创建 | USB-C 供电的 STM32F103 传感器节点（25 器件 / 16 网络），作为 ECO 基线 | 网表、BOM、PNG、DRC 0 error / 1 warning |
| `case-sensor-node` | Agent 真实 ECO 生成 | 同板新增 AHT20 温湿度传感器 + AO3400 低边输出（**32 器件 / 18 网络**） | 网表、BOM、PNG、DRC 0 error / 2 warning；**PCB 290 走线 / 23 过孔 / DRC 0 违规**；`eco_verify` 0 意外变更 |
| `case-mcu-substitution` | Agent 真实 ECO 生成 | STM32F103C8T6 → **GD32F303CCT6** 国产替代（32 器件 / 18 网络） | **网表 0 变化**；BOM 型号/厂商/料号更新；PCB 289 走线 / 23 过孔 / DRC 0 |
| `case-usbc-16p` | 自建基线 | USB-C 16P 全功能连接器版本（32 器件 / 18 网络） | 16P 基线，VBUS/GND/CC 连通 |
| `case-connector-costdown` | Agent 真实 ECO 生成 | USB-C **16P → 6P** 电源专用连接器降本（32 器件 / 18 网络） | 非 Pin-to-Pin；引脚 -13；CC1/CC2 保持 5.1k；PCB 290 走线 / DRC 0 |
| `case-industrial-node` | Agent 真实 ECO 生成 | **12–24V 工业输入**：端子 + 保险丝 + TVS + LM2596 5V Buck（40 器件 / 20 网络） | 0 意外网络；5V 反馈 10k/3.24k；保留 3.3V LDO 与全部负载；**120×80mm PCB 336 走线 / 20 过孔 / DRC 0** |
| `case-router` | Agent 从零建板 | **OpenWrt MT7688 五口路由开发板**：39 器件 / 43 网络 / 160×100mm PCB | 5×RJ45、USB、UART/I2C、12V→5V→3.3V；567 走线 / 63 过孔；Gerber/BOM/PDF/OBJ/STEP；3D 预览 |
| `case-01` | 改版演示 | 12V → 24V 电源板 | 契约 + diff + V0–V5 演示 |
| `case-02` | 计划中 | STM32F103 → GD32F303 | M1 加入 |
| `case-03` | 计划中 | USB-C 连接器降本替代 | M1 加入 |

> `case-01` 的 diff 是演示数据，用于让评审在没有本地 EDA 工程时也能看到交互；
> `case-official` / `case-self-built` / `case-sensor-node` 的网表、BOM、PNG、DRC 都是真实导出。
> `case-sensor-node` 不是手工画的：它由 Agent 在 `case-self-built` 基线上通过
> `eco_snapshot → eco_add_component → eco_connect_net → eco_export → eco_verify`
> 真实写入生成，验证 32 器件、6 个变更网络、0 意外变更、0 DRC error。
> 官方 `.eprj2` 二进制不提交，使用 `scripts/capture-case.ts` 从客户端示例目录采集。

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

## 证据与可复现

- `npm run evidence` 重新生成 `docs/evidence.json`：118 个已采集文件（网表、BOM、DRC、PCB 制造文件、验证器与测试）的 SHA-256 清单；
- 清单只含仓库相对路径，不含本机绝对路径；
- `npm run rerun-diff -- <runA> <runB>` 比较两次运行的导出产物：工业案例两次只读巡检的网表 / DRC / PNG **字节一致**；BOM 内容哈希一致（xlsx 内嵌导出时间戳，`docs/rerun-diff.json` 记录了归一化对比）；
- **验证接地复用索引**：只有整次运行全部验证通过的 patch 才写入 SQLite `knowledge` 表，`GET /api/knowledge` 与 `eco_reuse` 工具可检索；未验证的假设不污染后续；
- **V3 手册约束**：分压比、器件耐压、上拉电阻可执行检查（`--electrical`），错误分压/16V 电容上 24V 轨会被直接拦截；
- **执行驱动评测**：`packages/benchmark` 通过服务跑案例、与 `tests/expected/<case>.json` 比对，输出 `result.json` 与 JUnit；Web“运行对比”页展示两次运行的指标差异；
- 对照清单即可确认评审看到的产物与仓库内容一致。

## 演示脚本

- **动态演示网页**：[`docs/demo-player.html`](docs/demo-player.html)（浏览器打开，自动播放 9 个场景：案例 → 从零建板 → 复杂板 → 故障注入 → 验证阶梯 → 回滚 → 边界 → 仓库；空格暂停 / R 重播 / F 全屏，可直接录屏）；
- 分镜与命令见 [`docs/DEMO.md`](docs/DEMO.md)：自检 → 案例与 PCB → 真实 ECO → 中断回滚 → MCP → 证据。

## 安全与合规

- API Key 只放在 `.env.local`，`.gitignore` 排除；
- 所有写操作只允许在工程根目录内；
- 写入前快照，失败回滚；
- 只关闭 CLI 自己创建的会话；
- 仓库不包含任何本地推演工具或第三方二进制；
- lceda 二进制不提交，Docker 构建时从官方渠道获取。

## 许可证

Apache-2.0
