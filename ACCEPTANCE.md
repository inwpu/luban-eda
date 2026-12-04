# 目标验收表

| # | 验收项 | 判定标准 | 证据 | 状态 |
| --- | --- | --- | --- | --- |
| 1 | 环境可复现 | 新机器按 README 构建并跑通 `npm run doctor` | 构建日志 + doctor 输出 | M0 |
| 2 | EDA 真接入 | 所有读写经 `lceda-pro` CLI，工程为真实 `.eprj3` | 命令记录 + 工程文件 | M0 |
| 3 | 案例 A | 锁定项 0 改动、ERC 0 新增 error、BOM delta 符合预期、V3 通过 | `artifacts/` + result.json | ✅ 原理图 ECO + PCB 通过 |
| 3.1 | PCB 板框 | 80×60mm 板框，32 个封装导入 | `fixtures/case-sensor-node/pcb` | ✅ 已完成 |
| 3.2 | PCB 布局 | 自动布局完成，32/32 封装在板内 | PCB 文档 | ✅ 已完成 |
| 3.3 | PCB 布线 | 290 走线 / 23 过孔，DRC 0 违规 | PCB 文档 + DRC | ✅ 已完成 |
| 3.4 | 制造文件 | Gerber / Pick-and-Place / PDF / BOM | `fixtures/case-sensor-node/pcb` | ✅ 已完成（STEP 未导出） |
| 4 | 案例 B | 引脚映射正确、锁定网络不变、ERC 通过 | `fixtures/case-mcu-substitution` | ✅ 已完成（0 网络变化） |
| 4.1 | MCU 替换 | STM32F103C8T6 → GD32F303CCT6，BOM 更新 | 网表 + BOM | ✅ |
| 4.2 | 替换后 PCB | 289 走线 / 23 过孔 / DRC 0 | PCB 文档 | ✅ |
| 5 | 案例 C | USB 拓扑不变、CC 配置正确、成本下降 | `fixtures/case-connector-costdown` | ✅ 已完成（16P→6P） |
| 5.1 | 16P 基线 | 32 器件 / 18 网络，VBUS/GND/CC 连通 | `case-usbc-16p` | ✅ |
| 5.2 | 非 Pin-to-Pin 替换 | 20 pin → 7 pin，CC1/CC2 保持 5.1k | 网表 + 契约 | ✅ |
| 5.3 | 降本后 PCB | 复用 6P 布局，290 走线 / 23 过孔 / DRC 0 | PCB 文档 | ✅ |
| 6.1 | 工业输入 | 12–24V 端子 + 保险丝 + TVS + LM2596 5V Buck | `fixtures/case-industrial-node` | ✅ |
| 6.2 | 工业输入验证 | 40 器件 / 20 网络，0 意外网络，0 DRC error | `eco_verify` | ✅ |
| 6.3 | 工业输入 PCB | 120×80mm 功能分区布局，336 走线 / 20 过孔 / DRC 0 | `fixtures/case-industrial-node/pcb` | ✅ |
| 6 | 故障注入 D | V3 拦截错误引脚/分压，给出定位 | `packages/pi-luban/test/verify.test.ts` | ✅ 单测覆盖 |
| 7 | 故障注入 E | 中断可恢复、回滚无半成品：关闭会话 → 快照恢复 → SHA-256 比对 → 重跑 passed | `apps/server/test/rollback.test.ts` + 真实运行事件 | ✅ |
| 8 | Web 实时 | DAG/日志/diff/验证/审批实时更新 | 录屏 | M0 |
| 8.1 | 工程效果 | 真实原理图 PNG + 器件/网络/DRC/diff 可查看 | `fixtures/*/summary.json` + preview | M0 |
| 8.2 | 官方案例 | 打开官方示例并导出网表/BOM/PNG/DRC | `fixtures/case-official` | M0 |
| 8.3 | 自建案例 | 脚本创建 `.eprj3`：USB-C → AMS1117 → STM32F103 最小系统，25 器件 / 16 网络 | `fixtures/case-self-built` | M0 |
| 8.4 | 评审 BYOK | 前端填写 provider/model/key，仅内存保存并用于运行 | Web 设置 + `/api/model-config` | M0 |
| 8.5 | 人工干预 | 运行前审批、拒绝、终止 | Web 审批条 + `/approve` `/reject` `/abort` | M0 |
| 8.6 | 真实 ECO | Agent 在 25 器件基线上新增 AHT20 + MOSFET 输出，达到 32 器件 / 18 网络 | `case-sensor-node` + `artifacts/eco-sensor-output` | M0 |
| 8.7 | ECO 验证 | 0 意外网络变更、0 DRC error、锁定器件/网络 0 缺失 | `eco_verify` 输出 + 前后网表 | M0 |
| 8.8 | ECO 可回滚 | 快照/回滚工具可用，失败不保留半成品 | `eco_snapshot` / `eco_rollback` | M0 |
| 8.9 | MCP 生态 | 6 个工具可被任意 MCP 宿主调用：列案例/验证/打开/导出/快照/回滚 | `apps/server/src/mcp.ts` + MCP 冒烟 | ✅ 实测打开工程与导出网表 |
| 9 | DeepSeek 主模型 | 3 案例至少 1 轮完整通过 | 运行记录 | M2 |
| 10 | 多模型 | ≥3 家厂商模型完成至少 1 个案例 | `docs/MODELS.md` | 🟡 接口就绪，DeepSeek 已实测；其余需外部 Key |
| 11 | 证据闭环 | 每条结论有命令/JSON/哈希 | `docs/evidence.json`（118 文件 SHA-256）+ 运行产物表 | ✅ |
| 12 | 可复现 | 同输入同镜像重复运行结果一致 | `docs/rerun-diff.json`：4 个产物内容一致 | ✅ |
| 13 | 开源合规 | 仓库/文档/commit 无本地推演工具痕迹 | CI hygiene + git log | M0 |
| 14 | 文档完整 | 中文 README、安装/运行/预期结果、视频 | README + `docs/DEMO.md` | 🟡 视频待录 |
| 15 | 赛事合规 | 新立项、真实连续 commit、话题标签 | git log + README | M4 |

## 当前阶段

- M0：骨架、Docker、Pi+DeepSeek 冒烟、Web 壳、基础验证命令。
- M1：真实 fixture、EDA 工具全量、契约执行、案例 A。
- M2：案例 B/C、故障注入、回滚。
- M3：复用索引、多模型矩阵、MCP。
- M4：硬化、文档、视频、提交。
