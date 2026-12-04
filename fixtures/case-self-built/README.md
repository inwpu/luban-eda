# case-self-built — 自建 `.eprj3` 工程

这是一个完全由脚本创建的嘉立创EDA专业版工程：

- 工程：`project/`（`.eprj3` 文件夹 + JSON 源文件）
- 原理图：`Schematic2 / P1`
- 器件：`R1`（0402 电阻）+ `D1`（LED）
- 网络：`VCC` → `R1.1`；`R1.2` → `LED_A` → `D1.1`；`D1.2` → `GND`
- 采集物：
  - `summary.json` — 器件/网络/DRC 摘要，供 Web 控制台展示
  - `netlist.json` — 编辑器导出的真实网表
  - `bom.xlsx` — 编辑器导出的 BOM
  - `drc.json` — `SCH_Drc.check` 结果（0 error / 2 warning）
  - `preview.png` — 编辑器导出的原理图 PNG

复现采集：

```bash
npx tsx scripts/capture-case.ts \
  --project fixtures/case-self-built/project/"LubanSelfBuilt3 1796354047240.eprj3" \
  --out fixtures/case-self-built --title "自建示例：R1 + LED 指示电路" --board Board2
```

注意：在 macOS 上，`--path` 指向的文件必须位于客户端的 `APP_PROJECT_DIR`
（默认 `~/Documents/LCEDA-Pro/projects`）内，否则编辑器可能静默打开空工程。
把 `project/` 复制到该目录即可。
