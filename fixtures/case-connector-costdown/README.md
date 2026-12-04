# 案例 C：USB-C 16P → 6P 电源专用连接器降本

Agent 在 `case-usbc-16p` 基线上执行非 Pin-to-Pin 替代：

- J1：`USB-CF-SMT-013-HB`（16P，20 pin）→ `USB-TYPE-C6P`（6P，7 pin）；
- VBUS：B9/A9；GND：B12/A12/7；CC1：A5；CC2：B5；
- 保留 2×5.1k CC 下拉；
- 引脚数减少 13 个，连接器封装面积减小。

验证：

- 器件数 32 不变；
- V2 netlist diff：仅 GND/USB_5V 的引脚集合变化，0 意外网络；
- V3 引脚级：CC1/CC2/USB_5V 预期集合全部匹配；
- 原理图 DRC 0 error；
- PCB 复用已验证 6P 布局：290 走线 / 23 过孔 / DRC 0。

> 成本说明：本案例验证了引脚/封装层面的降本替代；实际 BOM 价格以 LCSC 当时报价为准。
