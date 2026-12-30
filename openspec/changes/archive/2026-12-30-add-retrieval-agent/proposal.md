# Proposal

## Why

现有离线页只接受预处理 JSONL。不同检索系统的字段、文档身份、片段粒度各异，直接转换为等级数组会丢失排名依据，并可能把局部标注当成全库标注。

## What Changes

- 参考 EvalAI 的列映射、等级标注、二元标注及位置标注，将原始记录适配为 EvalRift 检索标准记录，支持核对后评估与导出。
- 单页展示排名、漏检、指标适用题数。Agent 仅获一个检索质量工具，可提出映射、执行计算、定位问题。数据语义变更需要人确认。

## Capabilities

### New Capabilities

- `retrieval-evaluation` 统一检索适配、评估、单工具 Agent 和页面协作。

### Modified Capabilities

无。

## Impact

扩展 retrieval、复用 contracts/retrieval。提供本地 Node 服务和可选模型连接。无数据库、模型打标、检索服务调用或其他评估模块。
