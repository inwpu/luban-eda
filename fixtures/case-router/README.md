# 从零建板：OpenWrt MT7688 五口路由开发板

该案例没有预置工程：智能体从空 `.eprj3` 开始执行完整流程。

## 硬件

| 模块 | 器件 | 说明 |
| --- | --- | --- |
| 主控 | MT7688 核心板 L107（C2844011） | LCC-61，内置 5 口 10/100 PHY、USB 2.0、2.4G WiFi、UART |
| 以太网 | 5× HR911105A（C9900010004） | 带变压器 RJ45，P0–P4 对应 5 个 PHY |
| 电源 | DC-005 → F1/TVS → LM2596S-5.0 → AMS1117-3.3 | 12V 输入，5V/3.3V 双轨 |
| USB | USB-A 母座（C9900005029） | Host，5V 经保险丝 |
| 调试 | UART0 4P 排针、I2C 4P 排针 | 3.3V/TX/RX/GND、3.3V/SCL/SDA/GND |
| 人机 | 复位/WPS 按键、电源/系统/5×链路 LED | 低有效 |
| 天线 | IPEX 座 | ANT0 |

## 网络

43 个网络，包括 5 组以太网差分（TXP/TXN/RXP/RXN）、5 个链路 LED、USB DP/DM、UART、I2C、VIN12/VIN_F/SW5/V5/V3V3/VBUS/GND。

## PCB

- 160×100mm、2 层；
- 5 个 RJ45 一字排布在板边，主控居中，电源与接口分区；
- 567 走线 / 63 过孔；
- DRC：2 项板框与 USB 焊盘间距告警（连接器按板边放置），其余 0；
- 制造文件：Gerber、坐标、BOM、PDF；3D：OBJ 与 STEP（gzip）。

## 复现

```bash
# 工作台选择 case-router → router-from-scratch
# 或直接使用设计规格：designs/luban-router.json
```
