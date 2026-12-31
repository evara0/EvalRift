# Proposal

## Why

检索系统可将命中和标注导出为工作簿或 Parquet。手工中转 CSV 容易丢失 ID 前导零、嵌套列和工作表来源。

## What Changes

- 检索结果和独立标注均支持 Excel 与 Parquet，仍在浏览器本地读取。
- 多表工作簿显式选取结果表和可选标注表，按问题 ID 配对，复用现有映射和指标。

- 支持拖放或点选文件，点击提交后统一读取。

## Capabilities

### New Capabilities

- `retrieval-file-import` 将工作表和 Parquet 记录适配为逐题数据。

### Modified Capabilities

无。

## Impact

影响检索导入窗口、来源展示、前端静态资源、第三方许可及测试文档。不改变指标算法与模型接口。
