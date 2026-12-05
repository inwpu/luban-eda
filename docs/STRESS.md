# CM5 载板压力验证记录

- 基线验证：passed（47 项检查）
- 故障注入：12/12 被拦截；修复后重验通过：12/12

| # | 故障 | 期望 | 结果 | 修复后 | 失败项 |
| --- | --- | --- | --- | --- | --- |
| F1 | USB3_0 SSTX P/N 反 | failed | 拦截 | passed | pin-level expectations: USB3_0_TX_N: expected [J2.40, J8.8], got [J2.42, J8.8] / USB3_0_TX_P: expected [J2.42, J8.9], got [J2.40, J8.9] |
| F2 | PCIE RX P/N 反 | failed | 拦截 | passed | pin-level expectations: PCIE_RX_P: expected [J2.16, J3.43], got [J2.18, J3.43] / PCIE_RX_N: expected [J2.18, J3.41], got [J2.16, J3.41] |
| F3 | HDMI0 TX1/TX2 对交换 | failed | 拦截 | passed | pin-level expectations: HDMI0_TX2_P: expected [J2.70, J6.7], got [J2.76, J6.7] / HDMI0_TX1_P: expected [J2.76, J6.4], got [J2.70, J6.4] |
| F4 | 2.5G MDI BI0 P/N 反 | failed | 拦截 | passed | pin-level expectations: MDI2G_BI0_P: expected [J5.4, U4.22], got [J5.5, U4.22] / MDI2G_BI0_N: expected [J5.5, U4.23], got [J5.4, U4.23] |
| F5 | 3V3 反馈分压错误 | failed | 拦截 | passed | divider: 3V3 buck: vout 2.502V vs expected 3.3V (24.18%, tolerance 5%) |
| F6 | 1.6V 电容上 3V3 | failed | 拦截 | passed | max voltage: C1: 3V3=3.3V vs C1 max 1.6V |
| F7 | I2C 上拉缺失 | failed | 拦截 | passed | pin-level expectations: I2C1_SCL: expected [J15.5, R18.2, U1.56, U13.5, U14.1, U8.6], got [J15.5, U1.56, U13.5, U14.1, U8.6]; pull-up: I2C1_SCL: no resistor between I2C1_SCL and 3V3 |
| F8 | 1V8 早于 3V3 上电 | failed | 拦截 | passed | power: order: actual 5V -> 1V8 -> 3V3 -> 0V9 vs expected 5V -> 3V3 -> 1V8 -> 0V9 |
| F9 | EEPROM_WP 网络缺失 | failed | 拦截 | passed | pin-level expectations: EEPROM_WP: expected [J15.12, U1.20, U9.7], got [J15.12, U1.20] |
| F10 | 差分对引脚数不平衡 | failed | 拦截 | passed | pin-level expectations: HDMI1_SCL: expected [J2.47, J7.15], got [J7.15] |
| F11 | 意外网络（未允许） | failed | 拦截 | passed | netlist diff: changed: PMIC_EN, BOGUS_NET; unexpected: BOGUS_NET; pin-level expectations: PMIC_EN: expected [Q2.1, U1.99], got [Q2.1] |
| F12 | 器件数错误 | failed | 拦截 | passed | component count: 146 (expected 145) |

## PCB 阶段结果与规模边界

- 板框 160×100mm、**4 层**，`importChanges` 导入 **145/145 封装**；
- 自动布局完成（基线布局，器件密集）；
- **自动布线的真实边界（长跑实测）**：
  - 全量 145 器件 / 151 网络：100 分钟未返回；
  - 分组 low 组 48 个低速网络：**240 次轮询（约 4 小时）后 progress 48%，仍 running**；job 未完成时不落盘，工程中只有手工布线的 6 条差分；
  - 结论：立创经典布线器在 145 器件 / 4 层 / 密集自动布局下不具备可用的时间预算。这是工具边界，不是验证逻辑问题。
- **手工差分布线工具可用**：`pcb_PrimitiveLine.create(net, layer, x1,y1,x2,y2,width)` 按焊盘坐标落线，已布 6 条（PCIe TX/RX、USB3_0 TX）；自动避障仍需布线器。
- PCB DRC 如实记录：**107 项间距 + 582 项未连接**（布局密集 + 未完成布线），不伪造 0 DRC。
- 制造文件已导出：Gerber、Pick-and-Place、BOM、PDF；3D：STEP 72MB（gzip 13.9MB）+ OBJ 7.2MB。
- 3D 截图未采集（EDA 窗口无法稳定前置）；STEP/OBJ 作为 3D 证据。

## S5 中断回滚（真实 CM5 工程）

- 工程体积 8.8MB、145 器件；快照与恢复使用与服务端 abort 相同的 `rollback.ts`；
- 注入：截断一份 `.esch2` 源文件 + 留下 `half-written.eco.tmp`；
- `compareTree` 检出 dirty 1 / extra 1；
- `restoreSnapshot` 后 **clean=true**，半成品删除，源文件逐字节恢复；
- 结论：工程级回滚在复杂板规模下有效。

## 对照实验：76 器件 / 4 层“可布线”板（CM5-Lite）

为区分“器件数”与“层数/密度”的影响，另建一块 76 器件 / 82 网络 / 12 对差分的 CM5-Lite 板（120×80mm、4 层），保留 USB3/PCIe 2.0/2.5GbE/CAN FD：

- 原理图：76 器件 / 82 网络，346 标签 0 冲突；
- 布局：功能分区手工布局（电源 / CM5 / 接口 / 连接器）；
- 自动布线：low 组 28 个低速网络，**4 小时（240 次轮询）后 progress 69，仍 running**；
- 制造文件已导出（Gerber/PnP/BOM/PDF）。

结论：该版本经典布线器在 **4 层板**上即使降到 76 器件也无法在可用时间内完成；此前 2 层 80×60 板（39–40 器件）可在 25 分钟内完整布通。**瓶颈是层数/布线器实现，而非器件规模**。这是明确的工具边界，已如实记录。
