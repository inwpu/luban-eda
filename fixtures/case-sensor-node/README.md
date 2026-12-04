# case-sensor-node — 完整产品基线

这是自建板经过真实 ECO 后的完整产品工程：

- USB-C 6P 供电 + CC 下拉
- AMS1117-3.3
- STM32F103C8T6 最小系统（8MHz 晶振、复位、BOOT0、SWD）
- **AHT20 温湿度传感器**（I2C）
- **AO3400 低边输出 + 5.08mm 端子**（可驱动风扇/继电器，含续流二极管）
- 电源/用户 LED、I2C 排针

规模：**32 个器件 / 18 个网络**，DRC **0 error / 2 warning**。

该工程由 Agent 在 `case-self-built` 基线上通过真实 Source API 写入生成：

- 新增 U4/C9/Q1/R9/R10/D4/J4；
- 新增 `FAN_GATE`、`LOAD_NEG` 网络；
- 3V3/GND/I2C 扩展连接；
- `eco_verify` 检查 32 器件、6 个变更网络、0 意外变更、0 DRC error。

产物、网表、BOM、PNG、DRC 均由编辑器导出。
