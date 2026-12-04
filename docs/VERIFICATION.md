# 验证体系与故障注入

## 验证阶梯

| 层级 | 检查 | 证明什么 |
| --- | --- | --- |
| V0 | 源文件/格式校验 | 文件可被编辑器打开 |
| V1 | `SCH_Drc.check` / `PCB_Drc.checkDetailed` | 原理图/PCB 规则通过 |
| V2 | 前后网表语义 diff、BOM delta、器件数 | 只改了契约允许的内容 |
| V3 | 锁定网络/器件 + **引脚级期望网络** | 没有把 SDA/SCL、栅极等接错 |
| V4 | 可选 SPICE | 局部动态行为 |
| V5 | 人工审批 | 工程判断与责任 |

## 引脚级期望网络

只比较“网络名”会漏掉一类真实错误：

```text
AHT20.SDA 接到 I2C_SCL
AHT20.SCL 接到 I2C_SDA
```

两个网络都发生了预期内的“变化”，但引脚集合错了。因此 `eco_verify`
支持 `expectedNetPins`，逐网络比对排序后的 `位号.引脚` 集合：

```json
{
  "I2C_SCL": ["J3.2", "R5.2", "U2.42", "U4.3"],
  "I2C_SDA": ["J3.3", "R6.2", "U2.43", "U4.4"],
  "FAN_GATE": ["R10.1", "R9.1", "U2.16"],
  "LOAD_NEG": ["D4.2", "J4.2", "Q1.3"]
}
```

## 故障注入单元测试

`packages/pi-luban/test/verify.test.ts` 覆盖：

| 故障 | 期望 |
| --- | --- |
| SDA/SCL 接反 | V3 引脚级失败（即使网络名在 allowed 中） |
| 锁定器件被删除 | V3 失败，列出缺失器件 |
| 出现未允许的网络 | V2 失败，列出 unexpected net |
| 器件数不符 | V2 失败 |
| DRC error | V1 失败 |

运行：

```bash
npm test
```

当前结果：**27/27 通过**（含回滚 4 项、知识索引 4 项、电气约束 6 项）。

## V3 手册派生电气约束

除引脚级期望外，`verifyEco` 支持可选的 `electrical` 规格，把手册里的关键数字变成可执行检查：

```json
{
  "rails": { "VIN_24V": 24, "5V": 5, "3V3": 3.3 },
  "dividers": [
    { "name": "buck 5V", "vref": 1.23, "rTop": 10000, "rBottom": 3240, "expectedVout": 5.0, "tolerancePct": 5 }
  ],
  "limits": [ { "designator": "C10", "maxVoltage": 50, "net": "VIN_24V" } ],
  "pullups": [ { "net": "I2C_SCL", "rail": "3V3" } ]
}
```

- **分压**：`Vout = Vref × (1 + Rtop/Rbottom)`，与期望值比较（默认 5% 容差）；
- **耐压**：网络电压不得超过器件额定（例如 16V 电容放在 24V 轨上直接失败）；
- **上拉**：关键网络必须有电阻桥接到指定电源轨（I2C、复位等）。

实测（`case-industrial-node`）：

```text
passed divider: buck 5V — vout 5.026V vs expected 5V (0.53%)
passed max voltage: C10 — VIN_24V=24V vs C10 max 50V
passed pull-up: I2C_SCL — via R5
failed divider: buck 5V — vout 3.847V vs expected 5V (23.06%)   # 故意改错分压
```

CLI：

```bash
luban verify --before before.json --after after.json --case case-industrial-node \
  --electrical electrical.json
```

## 验证接地的复用索引

只有**整次运行的所有 `verification_result` 都 passed** 且至少存在一项检查时，
该运行的 `patch_applied` 才会写入复用索引（SQLite `knowledge` 表）。未验证的假设不会进入索引。

- `GET /api/knowledge?op=connect_net&net=I2C_SCL`：按操作/目标/网络/案例检索；
- 智能体工具 `eco_reuse`：规划前查询历史通过 patch（作为先例，不作为证明）；
- 同一运行内重复 patch 自动去重。

## 真实 ECO 的验证证据

`case-self-built → case-sensor-node`：

- 器件 25 → 32；
- 新增网络 `FAN_GATE`、`LOAD_NEG`；
- 变更网络 `3V3`、`GND`、`I2C_SCL`、`I2C_SDA`；
- 0 意外变更；
- 锁定器件/网络 0 缺失；
- 原理图 DRC 0 error；PCB DRC 0 违规；
- 产物：before/after 网表、BOM、PNG、DRC、ECO.md。
