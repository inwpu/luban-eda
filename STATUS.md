# 项目进度与验收状态

> 更新：2026-12-04
>
> 仓库：<https://github.com/inwpu/luban-eda>
>
> 当前阶段：M1 完成（真实 ECO + PCB 布局/布线/制造文件），准备进入 M2

---

## 1. 里程碑总览

| 阶段 | 状态 | 说明 |
| --- | --- | --- |
| M0 底座 | ✅ 完成 | Pi 1.7.0、DeepSeek、BYOK、审批、Web 六页面、SQLite 事件库、Dockerfile、自检 |
| M1 工具层与真实工程 | ✅ 完成 | 官方案例、自建 25 器件基线、Agent 真实 ECO（32 器件）、PCB 布局/布线/Gerber 已完成 |
| M2 案例 B/C + 工业输入 + 回滚 + 从零建板 | ✅ 完成 | 案例 B/C、工业输入、中断回滚；OpenWrt MT7688 五口路由板从零构建（39 器件/43 网络/PCB/3D） |
| M3 多模型 + MCP | 🟡 部分完成 | MCP Server 已实现并实测；多模型矩阵待做 |
| M4 提交 | ⬜ 待开始 | 视频、最终验收表、站点/复现说明、提交 |

## 2. 已完成且可复现

### 2.1 运行底座

- Pi **1.7.0**（本地锁版本，npm overrides 固定）；
- DeepSeek 主模型（`deepseek-flash` / `deepseek-v4-pro`）；
- 评审 BYOK：前端填写 provider/model/API Key，服务端内存保存，不写库/日志/仓库；
- 运行前契约审批、拒绝、终止；
- 实时事件：工具调用、DAG、Markdown 输出、验证阶梯、产物。

### 2.2 真实工程

| 案例 | 规模 | 状态 |
| --- | --- | --- |
| `case-official` | 官方 33 器件 / 16 网络 | ✅ 真实网表、BOM、PNG、DRC（0 error / 1 warning） |
| `case-self-built` | 自建 25 器件 / 16 网络 | ✅ USB-C → AMS1117-3.3 → STM32F103 最小系统 |
| `case-sensor-node` | ECO 后 32 器件 / 18 网络 | ✅ 新增 AHT20 + AO3400 输出，真实网表/BOM/PNG/DRC |
| `case-usbc-16p` | 32 器件 / 18 网络 | ✅ USB-C 16P 基线 |
| `case-connector-costdown` | 32 器件 / 18 网络 | ✅ 16P→6P 降本结果，引脚 -13 |
| `case-industrial-node` | 40 器件 / 20 网络 | ✅ 12–24V 输入 + LM2596 5V Buck |

### 2.3 Agent 真实 ECO

基线 `case-self-built` → 结果 `case-sensor-node`：

```text
eco_parse_project → eco_snapshot → eco_export(before)
→ eco_add_component × 7
→ eco_connect_net × 6
→ eco_export(after) → eco_verify → ECO.md
```

| 验证项 | 结果 |
| --- | --- |
| 器件数 | 32 / 32 通过 |
| 变更网络 | 3V3、GND、I2C_SCL、I2C_SDA、FAN_GATE、LOAD_NEG |
| 意外网络变更 | 0 |
| 锁定项缺失 | 0 |
| DRC | 0 error |
| 产物 | before/after 网表、BOM、PNG、DRC、ECO.md |

### 2.4 案例 B：主控国产替代

- U2：STM32F103C8T6 → **GD32F303CCT6**（LQFP-48，Pin-to-Pin）；
- 网表变化：**0**；器件数 32 不变；
- 原理图 DRC 0 error；
- PCB 重新导入后 289 走线 / 23 过孔 / DRC 0 违规；
- BOM：U2 型号/厂商/LCSC 料号更新；
- 结果工程：`fixtures/case-mcu-substitution/`。

### 2.5 案例 C：USB-C 16P → 6P 降本

- J1：`USB-CF-SMT-013-HB`（16P，20 pin）→ `USB-TYPE-C6P`（6P，7 pin）；
- 非 Pin-to-Pin：VBUS/GND/CC1/CC2 重新映射；
- 保留 2×5.1k CC 下拉；
- 引脚减少 13，封装面积减小；
- 网表变化：仅 GND/USB_5V 引脚集合，0 意外网络；
- V3 引脚级：CC1/CC2/USB_5V 期望集合匹配；
- PCB 复用已验证 6P 布局：290 走线 / 23 过孔 / DRC 0；
- 结果工程：`fixtures/case-connector-costdown/`。

### 2.6 工业输入变体：12–24V

- 移除 USB-C J1/R7/R8；
- 新增 J5 2P 端子、F1 保险丝、D5 SMBJ24A TVS；
- 新增 U5 LM2596S-ADJ + 33uH + SS34 + 100uF/50V + 220uF/16V + 反馈 10k/3.24k；
- 保留 AMS1117-3.3 与全部 3.3V 负载；
- 32→40 器件、18→20 网络；
- 0 意外网络、0 DRC error；
- PCB：120×80mm、2 层，按功能分区手工布局后重布线：336 走线 / 20 过孔 / DRC 0；
- Gerber / Pick-and-Place / BOM / PDF / 预览图已导出；
- 结果工程：`fixtures/case-industrial-node/`（含 `pcb/`）。

### 2.7 Web 控制台

- 概览：运行统计、系统健康、最近运行、案例；
- 案例：官方 / 自建 / ECO 后产品；原理图、器件、网络、DRC、产物、契约；
- 运行：筛选/搜索；
- 运行详情：实时 DAG、事件、Markdown、验证、变更、产物、审批；
- 工作台：案例 → 契约 → 任务/模型 → 启动；
- 设置：BYOK、健康检查、运行时、隐私边界。

### 2.8 验证器与故障注入

- V0–V3 分层验证；
- `eco_verify` 支持**引脚级期望网络**，能拦截 SDA/SCL 接反；
- 单元测试覆盖：SDA/SCL 接反、锁定器件删除、意外网络、器件数不符、DRC error；
- 文档：`docs/VERIFICATION.md`。

### 2.9 MCP Server

- `bin/luban.ts mcp` 启动 stdio MCP Server；
- 6 个工具：`luban_list_cases`、`luban_verify_eco`、`luban_open_project`、`luban_export`、`luban_snapshot`、`luban_rollback`；
- 实测：客户端列出 6 个工具；打开工业输入工程返回 `Board2 / Schematic2 / PCB2`；导出 110,275 字节网表；引脚交换校验返回 2 处不匹配；
- 宿主提供模型，鲁班只提供 EDA/验证工具，实现与 Claude Code / Codex / Trae 等生态的解耦接入。

### 2.10 从零建板：OpenWrt MT7688 五口路由开发板

- 输入：`designs/luban-router.json`（39 器件、43 网络、PCB 坐标）；
- 智能体工具：`board_create_project` / `board_add_parts` / `board_label_nets` / `board_export_netlist` / `board_sync_pcb` / `board_route_pcb` / `board_export_pcb` / `board_3d_preview`；
- 原理图：网络标签贴在引脚端点并朝器件外侧，避免相邻引脚误连；网表 39 器件 / 43 网络；
- PCB：160×100mm、2 层，5×RJ45 一字排布，567 走线 / 63 过孔；
- 3D：嘉立创 3D 预览截图 + STEP（24.4MB，gzip 后 4.8MB）+ OBJ；
- 智能体真实运行：`run-1796373398575-c439421f` **passed**，网表校验 39/43，PCB 520 走线 / 48 过孔；
- 智能体在校验中发现两处设计规格缺陷并报告：`SYS_LED` 漏连 `D2.1`、USB-A 焊盘越过板框；两项已修复并重建；
- 结果：`fixtures/case-router/`。

### 2.11 复杂载板压力验证（CM5）

- 设计规格：`designs/cm5-carrier.json`（145 器件 / 151 网络 / 30 对差分 / 电源时序 / 12 类故障）；
- 原理图：从零构建完成，网表 145 器件 / 151 网络，625 个网络标签 0 冲突；
- 验证：12 类故障注入 12/12 拦截（差分极性/交换、MDI 线序、分压、耐压、上拉、时序、缺失网络、引脚不平衡、意外网络、器件数）；
- PCB：160×100mm、4 层，145 封装导入，自动布局完成；自动布线器长跑 4 小时后低速组仍 48% 进度（如实记录为工具边界），手工差分布线工具演示 6 条；Gerber/坐标/BOM/PDF/STEP/OBJ 已导出；
- 对照实验：76 器件 / 4 层 CM5-Lite，4 小时布线未完成，确认瓶颈在 4 层布线器而非器件数；2 层中小板仍可完整布通；
- 文档：`docs/STRESS.md` / `docs/STRESS.json`。

### 2.12 智能体入口与记忆

- CLI：`init` / `validate` / `plan` / `verify`（支持 `--electrical`）/ `report` / `test --mock` / `bench`；
- 评测：`packages/benchmark` 输出 `result.json` + JUnit，与 `tests/expected/<case>.json` 比对；
- Web：新增“运行对比”页（同案例不同模型/参数的指标差异）；
- 复用索引：只有整次运行全部验证通过的 patch 才写入 `knowledge` 表，`GET /api/knowledge` 与 `eco_reuse` 工具可检索；
- V3 手册约束：分压比、器件耐压、上拉电阻可执行检查，错误分压/耐压被直接拦截；
- 验证文档：`docs/VERIFICATION.md`。

### 2.13 工程质量

- `npm run typecheck` 通过；
- `npm test` **28/28** 通过（故障注入 6 项、回滚 4 项、知识索引 4 项、V3 电气约束 6 项、benchmark 1 项）；
- `npm run build:web` 通过；
- `npm run doctor` 6/6（本机 Mac + lceda 4.1.123）；
- Docker：Ubuntu 24.04 镜像构建成功；容器内 Pi 1.7.0、Node 22.23、lceda 4.1.123；容器内 live 只读巡检 `passed`（125 事件，导出网表/BOM/PNG/DRC 并计算哈希）；
- `npm run self-test` 真实 EDA 无头闭环通过；
- 开源目录无 Key、无本地绝对路径、无私有推演工具痕迹。

## 3. 已完成：PCB 布局 / 布线 / 制造文件

`case-sensor-node` 已并入 PCB：

- 80 × 60 mm 板框，2 层；
- 32/32 封装从原理图导入；
- 自动布局完成；
- 经典引擎自动布线：**290 段走线、23 个过孔**；
- PCB DRC：**passed，0 违规**；
- 产物：Gerber ZIP、Pick-and-Place CSV、PCB BOM、PCB PDF、PCB DRC JSON；
- Web 案例页新增 **PCB** 页，可预览与下载。

> 极速引擎在该板上返回 0 走线，改用经典引擎 `optimization=1` 后成功。
> 详见 `docs/PCB.md`。

## 4. 待办

1. **多模型矩阵**：OpenAI / Anthropic / Gemini / Qwen（DeepSeek 主模型已实测）；
2. **演示视频与最终验收表**。

## 5. 关键提交

| Commit | 内容 |
| --- | --- |
| `fc40b4a` | 真实 ECO：AHT20 + MOSFET 输出，32 器件 / 18 网络 |
| `e64fce1` | PCB：板框/布局/290 走线/23 过孔/DRC 0/Gerber + Web PCB 页 |
| `8c56f0d` | 引脚级 ECO 验证 + 6 个故障注入单测（13/13） |
| `9f481ac` | 案例 B：STM32F103 → GD32F303CCT6，0 网络变化 + BOM/PCB 更新 |
| `7f09f43` | 案例 C：USB-C 16P → 6P 降本，引脚 -13，0 意外网络 |
| `28c8323` | 工业输入案例：12–24V 端子 + LM2596 Buck，40 器件 / 20 网络 + 120×80 PCB 336 走线 / DRC 0 |
| `a38e090` | 中断回滚：关闭会话 + 快照恢复 + SHA-256 比对（17 个单测） |
| `f9d36e7` | MCP Server：6 个工具，被任意 MCP 宿主调用 |
| `c8f5cbc` | 产物哈希与重跑对比：118 文件证据清单、两次巡检内容一致 |
| `be8ed3f` | 从零建板：OpenWrt MT7688 五口路由开发板（39 器件 / 43 网络 / PCB / 3D） |
| `7f5e865` | CM5 载板压力板：145 器件 / 151 网络 / 30 对差分 / 12 类故障注入 |
| `c5695c6` | CM5 PCB：4 层 160×100、145 封装、布局、制造文件与布线器边界 |
| `132fcab` | 对照板 CM5-Lite：76 器件 / 4 层，确认布线器瓶颈在层数 |
| `d104154` | CI workflow + 第三方许可证清单 + GitHub topics |
| `bfdaaf7` | 自建板上调为 25 器件 USB-C STM32 节点 |
| `6e92380` | Web 重构为六页面控制台 |
| `d4a2792` | 统计 / 健康检查 / 案例产物接口 |
| `9bb74f0` | 官方 + 自建真实工程采集 |
| `a525c85` | M0 初始版本 |

## 6. 验收状态

| # | 验收项 | 状态 |
| --- | --- | --- |
| 1 | 环境可复现 | ✅ doctor 6/6 + Docker 构建通过 |
| 2 | EDA 真接入 | ✅ 全部案例与运行走真实 CLI |
| 3 | 案例 A | ✅ 原理图 ECO + PCB 布线 + DRC 0 违规 + Gerber 已通过 |
| 4 | 案例 B | ✅ STM32F103→GD32F303CCT6，0 网络变化 + BOM 更新 |
| 5 | 案例 C | ✅ 16P→6P 降本，0 意外网络 |
| 6 | 故障注入 D | ✅ 验证器单测已覆盖错误引脚/意外网络 |
| 7 | 故障注入 E | ✅ 真实运行中止 → 关闭会话 → 快照回滚 → 半成品清除 → 重跑 passed |
| 8 | Web 实时 | ✅ WebSocket 事件流 + 多页面截图 |
| 9 | DeepSeek 主模型 | ✅ 真实 ECO 通过 |
| 10 | 多模型 | 🟡 接口就绪（`docs/MODELS.md`）；DeepSeek 已实测，其他厂商待评审 Key |
| 11 | 证据闭环 | ✅ 118 个文件 SHA-256 清单（`docs/evidence.json`，`npm run evidence`） |
| 12 | 可复现 | ✅ 两次只读巡检：网表/DRC/PNG 字节一致；BOM 内容一致（仅 xlsx 导出时间戳不同），`docs/rerun-diff.json` |
| 13 | 开源合规 | ✅ 工作区/历史扫描干净 |
| 14 | 文档完整 | 🟡 README/STATUS/验收表持续更新；演示脚本已就绪 |
| 15 | 赛事合规 | 🟡 真实 commit 持续提交，视频待做 |
