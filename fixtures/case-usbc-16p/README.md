# case-usbc-16p — USB-C 16P 基线

完整产品的一个“全功能连接器”版本：

- J1：USB-CF-SMT-013-HB（16P，20 pin，含 D+/D-/SBU）；
- VBUS：A4/A9/B4/B9；GND：A1/A12/B1/B12 + SHELL；
- CC1/CC2：A5/B5 + 2×5.1k 下拉；
- D+/D-/SBU 不接（本产品仅用 USB 供电）。

规模：32 器件 / 18 网络。

该案例作为“16P → 6P 降本替代”的基线；Agent 任务会把 J1 换成
USB-TYPE-C6P（6P，7 pin），并重新映射 VBUS/GND/CC1/CC2。
