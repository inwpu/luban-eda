# 案例 B：STM32F103 → GD32F303CCT6 国产替代

这是一次真实的供应链替代 ECO：

- U2：`STM32F103C8T6` → `GD32F303CCT6`
- 封装：LQFP-48（Pin-to-Pin）
- 供应商：GD32 / 兆易创新，LCSC C116151
- 网络变化：**0**
- 器件数：32（不变）
- 原理图 DRC：0 error / 3 warning
- PCB：封装相同，重新导入后 **289 走线 / 23 过孔 / DRC 0 违规**
- BOM：U2 的型号、厂商、供应商料号更新

验证：

- V2 netlist diff：none；
- V3 锁定网络/器件：无缺失；
- V3 引脚级期望：I2C/FAN_GATE/LOAD_NEG 等关键网络引脚集合全部匹配。

该案例由 Agent 通过 `eco_replace_component` 在 `case-sensor-node` 上真实执行，
再同步 PCB 生成。
