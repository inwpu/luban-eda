# case-01 — 改版演示（12V → 24V）

本案例用于演示“约束锁定的增量改版”：

- `contract.json`：可执行变更契约（锁定 USB/5V/GND/FB，允许改 D1/R1/R2/C1）；
- `summary.json`：Web 控制台展示用的器件/网络/DRC/diff 摘要；
- `power_board.eprj3/`：真实工程占位，M1 会替换为可打开的 PCB 工程。

`summary.json` 中的 diff 是演示数据，用于让评审在没有本地 EDA 工程时也能看到
“锁定项 / 允许变更 / 验证阶梯”的交互效果；真实执行仍通过 lceda CLI 完成。

真实案例采集请参考 `fixtures/case-self-built/README.md` 和
`fixtures/case-official/README.md`。
