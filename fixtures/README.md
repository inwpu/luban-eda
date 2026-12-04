# Fixtures

| 案例 | 说明 |
| --- | --- |
| `case-official` | 客户端官方示例，33 器件 / 16 网络；二进制不入库，用采集脚本生成 |
| `case-self-built` | 自建 25 器件 / 16 网络 USB-C STM32 开发板，作为 ECO 基线 |
| `case-sensor-node` | Agent 真实 ECO 后的 32 器件 / 18 网络环境监测节点（AHT20 + MOSFET 输出） |
| `case-01` | 12V→24V 演示契约与 diff（无真实工程） |

每个案例通常包含：

- `contract.json` — 可执行变更契约；
- `summary.json` — Web 控制台展示用的器件/网络/DRC 摘要；
- `netlist.json`、`bom.xlsx`、`drc.json`、`preview.png` — 编辑器真实导出；
- `project/` — `.eprj3` 文件夹工程（官方案例除外）。
