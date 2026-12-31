# Proposal

## Why

现有两个上传区域和工作表选择要求用户预先区分数据角色，难以处理多文件和多表的混合数据。

## What Changes

- 统一点击及拖拽多文件上传，支持增删，提交后逐文件、逐表解析，汇总跳过原因，可用来源继续映射。
- 每个 Excel 工作表作为独立来源，映射字段显示来源并支持多选。
- 按问题 ID 关联互补数据并合并不同批次，相同问题的多份检索结果提示冲突。
- 智能映射入口放在映射阶段，保留原评估直到成功确认。

## Capabilities

### New Capabilities

无。

### Modified Capabilities

- `retrieval-file-import`: 统一上传、多来源映射与合并。
- `retrieval-evaluation`: 多来源问题配对和冲突校验。

## Impact

影响检索页上传、映射界面、文件解析、适配器和智能映射，以及相关测试。
