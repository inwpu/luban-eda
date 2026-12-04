# 演示脚本（5–8 分钟）

面向评审的录制顺序。所有命令在仓库根目录执行。

## 0. 自检（30 秒）

```bash
npm run doctor      # node / pi 1.7.0 / lceda 4.1.123 / deepseek / workspace
npm run self-test   # 真实 EDA 无头 open → invoke → close
npm test            # 17 个单测
```

## 1. 启动控制台（20 秒）

```bash
npm run build:web
LUBAN_PORT=4390 npm run start
```

打开 `http://127.0.0.1:4390`，展示概览的通过率、案例数、系统健康。

## 2. 工程效果（90 秒）

进入 **案例 → 工业输入变体**：

- 左侧是真实嘉立创 EDA 导出的原理图 PNG；
- 40 器件 / 20 网络 / DRC 0 error；
- 切到 **PCB** 页：120×80mm、336 走线 / 20 过孔 / DRC passed，可下载 Gerber、坐标、BOM、PDF；
- 打开 **契约** 页，说明锁定网络与允许变更。

## 3. 真实 ECO（3 分钟）

**工作台** → 选择案例 → 任务 `eco-industrial-input` → 填写自己的 DeepSeek Key → 启动：

1. 契约生成，停在 `waiting_approval`；
2. 点击 **批准执行**；
3. 右侧事件流实时滚动：`eco_snapshot`、`eco_remove_component`、`eco_add_component`、`eco_connect_net`；
4. 验证阶梯逐项变绿：V0 格式、V1 ERC/DRC、V2 网表 diff、V3 引脚级；
5. 产物区出现网表、BOM、PNG、DRC，并带 SHA-256。

## 4. 中断与回滚（60 秒）

运行任意 ECO 任务，在写入阶段点击 **终止**：

- 事件流出现 `rollback_started` → `editor_closed` → `rollback_completed`；
- `clean=true`，工程目录与快照逐文件一致；
- 再次运行 `inspect`，能正常打开同一工程并 `passed`。

## 5. MCP 接入（60 秒）

```bash
npx tsx bin/luban.ts mcp
```

在 Claude Code 的 `.mcp.json` 里注册后，让宿主调用：

- `luban_list_cases`
- `luban_verify_eco`（演示引脚交换被拦截）
- `luban_open_project` + `luban_export`

## 6. 证据（30 秒）

```bash
npm run evidence                       # docs/evidence.json：118 个文件 SHA-256
npm run rerun-diff -- <runA> <runB>    # docs/rerun-diff.json：两次巡检内容一致
```

## 录制提示

- 终端字号 16+，浏览器缩放 90%；
- 真实运行需要 EDA 客户端 4.1.123 与自己的 DeepSeek Key；
- 不录 Key 输入过程，或录制时遮挡输入框。
