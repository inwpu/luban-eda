# case-industrial-node — 12–24V 工业输入变体

Agent 在 6P 产品 `case-connector-costdown` 上执行的真实 ECO：

## 移除

- J1 USB-C、R7/R8 CC 下拉。

## 新增

- J5 `KF2EDGK-5.08-2P`：12–24V 输入端子；
- F1 `ASMD1206-020`：输入保险丝；
- D5 `SMBJ24A`：输入 TVS；
- U5 `LM2596S-ADJ` + L1 `33uH` + D7 `SS34` + C10 `100uF/50V` + C11 `220uF/16V` + C12 `100nF` + R11 `10k` + R12 `3.24k`：12–24V → 5V Buck；
- 保留 U1 `AMS1117-3.3` 与全部 3.3V 负载。

## 验证

- 器件：32 → **40**；
- 网络：18 → **20**；
- 变更网络：CC1/CC2 移除；GND/USB_5V 扩展；新增 VIN_24V/VIN_FUSED/BUCK_SW/BUCK_FB；
- 意外变更：0；
- 原理图 DRC：0 error / 4 warning；
- 引脚级：VIN_24V、BUCK_SW、BUCK_FB、USB_5V、I2C、FAN_GATE、LOAD_NEG 全部匹配；
- 5V 反馈：10k / 3.24k，Vref 1.23V → 约 5.0V。

结果工程见本目录；PCB 需要针对 40 器件重新布局/布线（自动布局基线）。
