# case-self-built — 自建 USB-C STM32 传感器节点

这是一个完全由脚本创建的嘉立创EDA专业版 `.eprj3` 工程，不是玩具电路：

- **供电**：USB-C 6P → 5.1k CC 下拉 → AMS1117-3.3 → 3.3V
- **主控**：STM32F103C8T6 最小系统
- **时钟**：8MHz 晶振 + 2×20pF 负载电容
- **复位/启动**：10k 上拉、复位按键、100nF、BOOT0 10k 下拉
- **调试**：4-pin SWD 排针
- **指示**：电源 LED、用户 LED（PA5）
- **扩展**：4-pin I2C 排针 + 2×4.7k 上拉
- **去耦**：4×100nF + 2×10uF

规模：**25 个器件 / 16 个网络**，DRC **0 error / 1 warning**
（warning 是 GND 标签在 A4 图框边界外，非电气错误）。

## 目录

- `project/` — `.eprj3` 文件夹（JSON 源文件 + sch/pcb/panel）
- `summary.json` — 器件/网络/DRC 摘要，供 Web 控制台展示
- `netlist.json` — 编辑器导出的真实网表
- `bom.xlsx` — 编辑器导出的 BOM
- `drc.json` — `SCH_Drc.check` 结果
- `preview.png` — 编辑器导出的原理图 PNG
- `contract.json` — 只读巡检契约

## 复现采集

```bash
npx tsx scripts/capture-case.ts \
  --project fixtures/case-self-built/project/"LubanSensorNode 1796356204813.eprj3" \
  --out fixtures/case-self-built \
  --title "自建示例：USB-C 供电的 STM32F103 传感器节点" \
  --board Board2
```

注意：macOS 上 `--path` 指向的工程需要位于客户端 `APP_PROJECT_DIR`
（默认 `~/Documents/LCEDA-Pro/projects`）内；服务启动时会自动把该 fixture
复制到该目录，供实时巡检使用。
