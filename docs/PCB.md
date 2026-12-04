# PCB 布局、布线与制造文件

## 结果

`case-sensor-node` 的 PCB：

| 项 | 结果 |
| --- | --- |
| 板框 | 80 × 60 mm，2 层 |
| 封装 | 32/32 从原理图导入 |
| 走线 | 290 段 |
| 过孔 | 23 个 |
| DRC | **passed，0 违规** |
| Gerber | 2 层铜/丝印/阻焊/锡膏/板框/钻孔 |
| 坐标 | Pick-and-Place CSV |
| BOM | PCB BOM XLSX |
| 文档 | PCB PDF |

制造文件位于 `fixtures/case-sensor-node/pcb/`。

## 实际流程

```text
打开 PCB2
→ 在 BOARD_OUTLINE(11) 用 Polyline 画 80×60mm 板框
→ pcb_Document.importChanges(schUuid, true) 导入 32 个封装
→ pcb_Document.startAutoLayout() 并轮询 getAutoJobStatus
→ pcb_Document.startAutoRouting({ optimization: 1, RoutingNets: 全部网络 })
→ 轮询作业到 completed
→ pcb_Drc.checkDetailed({}) → 0 违规
→ pcb_Document.save()
→ 分文件导出 Gerber / Pick-and-Place / BOM / PDF
```

## 关键经验

1. **极速引擎（optimization=2）在该板上返回 0 走线**，日志显示
   `expanded 0 -> routes.json`；改用经典引擎 `optimization=1` 后成功布出
   290 段走线。
2. `PCB_Document` 的一次性返回所有制造文件会超过 CLI 的 8MB 结果上限；
   必须**分文件导出**。
3. 自动布局是可用基线，不是最终美观布局；后续可以针对连接器位置、
   电源回路、去耦距离做人工优化。
4. `pcb_Drc.checkDetailed({})` 返回 `state: passed`、`totalCount: 0`，
   这是本 PCB 的门禁证据。

## 复现约定

- 工程：`fixtures/case-sensor-node/project/`
- 板框：80 × 60 mm
- 层数：2
- 布线引擎：经典引擎（`optimization: 1`）
- 目标：DRC 0 违规，Gerber 可打开

> 说明：PCB 布局目前是自动布局基线；原理图、网表、BOM、ECO 验证已经完整，
> 布局美观度/电源完整性/EMC 属于后续人工优化项。

## 从零建板：OpenWrt MT7688 五口路由开发板

`case-router` 是智能体从空工程构建的完整板卡，不是改版：

| 项 | 结果 |
| --- | --- |
| 板框 | 160 × 100 mm，2 层 |
| 封装 | 39/39 从原理图导入 |
| 走线 | 567 段 |
| 过孔 | 63 个 |
| DRC | 2 项（USB 连接器焊盘与板框间距），其余 0 |
| 制造文件 | Gerber / 坐标 / BOM / PDF |
| 3D | 嘉立创 3D 预览截图；STEP 24.4MB（gzip 4.8MB）、OBJ 1.4MB |

布局按功能分区：5 个 RJ45 一字排布在板边，主控居中，电源与接口分区。

3D 预览通过 `pcb_Document.openPcb3DPreview` 打开，STEP 通过
`pcb_ManufactureData.get3DFile('...','step',['Component Model'],'Outfit',true)`
生成；STEP 超过 CLI 8MB 结果上限，改用
`sys_FileSystem.saveFileToFileSystem` 直接写入客户端文档目录。

产物位于 `fixtures/case-router/pcb/`，3D 截图见 `docs/demo-router-3d.png`。
