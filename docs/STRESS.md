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
