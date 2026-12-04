# case-official — 官方示例工程

本案例使用嘉立创EDA专业版客户端自带的官方示例：

```text
~/Documents/LCEDA-Pro/example-projects/示例工程_快速入门.eprj2
```

工程包含 33 个器件、16 个网络；原理图 `波形产生与变换 / P1`，并带 PCB。
本目录的 `summary.json`、`netlist.json`、`bom.xlsx`、`drc.json`、`preview.png`
都是通过 `scripts/capture-case.ts` 从该官方工程真实导出的。

## 为什么不提交官方 `.eprj2`

官方示例随客户端分发，仓库不重新分发其二进制；请在本地用客户端自带文件采集：

```bash
npx tsx scripts/capture-case.ts \
  --project "$HOME/Documents/LCEDA-Pro/example-projects/示例工程_快速入门.eprj2" \
  --out fixtures/case-official --title "官方示例：波形产生与变换"
```

采集结果（当前）：

- 器件：33
- 网络：16
- DRC：0 error / 1 warning（`ATTRMATCHCODE`）
- 原理图 PNG：1600×1142
