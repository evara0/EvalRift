# 字段映射验收记录

## 范围

基线为 `main` 的 `274befc` 加本次工作区改动。Windows、Node.js v24.14.0、Chrome 159.0.8154.113，独立浏览器配置，全部使用合成数据。未提交、合并、部署或归档。真实模型验收见 3.3。

## 格式和规范

- `openspec validate --all --strict --no-interactive` 通过，覆盖主规范和变更。
- `git diff --check` 通过。Prettier 检查新增映射脚本、测试和服务端通过。

## 双文件上传整合版验收

### 页面模型设置

在下述整合版中接入模型设置后复跑全部 30 项测试，通过。隔离 Chrome 和本机模拟工具服务已验证连接测试、即时保存、智能映射、刷新、密钥不回显、切换地址和恢复启动设置。临时文件测试覆盖主动持久化、重启和清除。直接打开 HTML 已验证配置指引。7317 已重启，桌面和窄屏入口及双文件回归通过。截图在 `.local/model-settings.png`（1440×900）、`.local/model-mobile.png`（390×844）。未使用真实密钥或真实模型。

### 导入流程

当前本机服务来自 `E:\evalrift-agent-upload` 的 `feat/agent-upload`，以 `274befc` 为起点，整合原 Agent 任务及 `feat/import-spreadsheet-parquet` 的未提交导入功能，两个原目录保持不变。

- Node 测试 27 项通过。Chrome 在临时端口和 http://127.0.0.1:7317/ 均验证双上传入口，未选择、只选择标注、移除检索结果及读取失败时置灰。选择检索结果后可点击智能映射提交，普通提交不会自动分析。
- 两份合成 JSONL 通过建议、批量应用、下拉框格式联动、撤销、人工修改、提交及刷新后纠正复用。多表 Excel 取消和重新选择、Parquet 普通提交及 Parquet 与 JSON 双文件配对通过。保留导入版的文档标注范围约定，详情见 README。
- 7317 实测截图在本机 `.local/dual-empty.png`、`.local/dual-ready.png`（1536×824）、`.local/dual-mobile.png`、`.local/dual-mobile-ready.png`（390×844）。真实模型未配置。

## 原单文件页面的历史验收（E:\evalrift）

- `node --test navigation.test.js retrieval/*.test.js contracts/retrieval/*.test.js` 共 20 项通过。包含嵌套路径、跨文件配对、命中约束、隐私过滤、工具边界、历史冲突与导入去重。
- 本地 HTML 和按 Pages 工作流文件清单在本机组装的静态页面均通过 Chrome 检查。#012 的 Top 3 与 Top 5 召回率分别为 50% 和 100%。既有离线导入及片段示例回归通过。
- 依次导入 `examples/mapping-first.jsonl`、`examples/mapping-next.jsonl`。手动将父文档从 `parent_id` 改成 `source_doc`，撤销和再次批量应用均保留手改。未确认标注范围的失败提交、预览均无记忆。成功评估后刷新并换文件，同来源能复用一次纠正。全局停用、单条停用、换来源、单条删除后均不再引用。
- 本机 Node 服务连接回环模拟 Chat Completions。未点击时不调用模型，点击后展示模型推荐，再次导入时请求包含纠正编号，不含合成问题、文件名、来源系统和实际 ID。延迟返回不能覆盖手改，非法操作回退本地。浏览器存储被禁用时仍可评估。服务拒绝访问 `.env`、`.env.example` 与服务端协议脚本。
- 本机截图在忽略目录 `.local/`，包括 `mapping-desktop.png`（1280×850）、`mapping-mobile.png`（390×844）、`mapping-memory.png`（1280×940）。窄屏导入弹窗无横向溢出。

## 上传入口复验

Chrome 本地合成文件验证通过。打开「导入数据」时按钮可见且禁用，点击不触发分析。首次解析失败仍置灰，成功后启用，点击可生成建议。关闭后重新导入回到禁用状态。桌面和窄屏均无横向溢出。截图位于本机 `.local/upload-empty.png`、`.local/upload-ready.png`（1280×850）以及 `.local/upload-mobile-empty.png`、`.local/upload-mobile-ready.png`（390×844）。20 项自动化测试和模拟服务回归通过。

## 2.4 推荐来源标识

- 格式检查通过。OpenSpec 严格校验通过，Git 差异检查仅提示换行符转换。
- 功能检查通过。Node 测试 31 项通过，覆盖规则编号为 0、模型补充、一致、分歧、记忆优先和留空。Chrome 159 隔离环境用合成数据和模拟接口验证 7 项建议中各有 1 项分歧、补充和一致，另有 4 项规则。分歧置顶，同时展示规则和模型路径。应用、手改和撤销保留来源，空建议及接口失败回到本地匹配。复测双文件、选表、模型设置、历史记忆和离线入口通过。
- 桌面和窄屏实测无横向溢出。本机合成数据截图为 `.local/mapping-sources.png`（1280×960）、`.local/mapping-sources-mobile.png`（390×844）、`.local/mapping-memory.png`（1536×824）和 `.local/mapping-fallback.png`（1280×900）。另检查了 320 像素宽度。

## 3.3 真实模型验收通过

在上述基线和未提交整合版上，使用 7317 的已保存配置和隔离 Chrome，调用 DeepSeek 官方 deepseek-flash。页面连接测试接口返回成功。未调整思考模式或工具调用参数，三次请求均成功，未发生本地降级。

两份 mapping-first / mapping-next 合成样例各增加 normalized_input 列，指定同一合成来源。首次 9 字段返回 7 项建议，均与规则一致。将问题文本从 input_content 改为 normalized_input、父文档从 parent_id 改为 source_doc，成功评估后刷新。第二次请求包含两条可信纠正，各计一次。检查本地记忆合并前的接口响应，模型返回的两项路径均与纠正一致。页面显示 5 项与规则一致、2 项历史记忆，批量应用后复核下拉值正确。两轮各 2 题，Top 3 命中率与召回率均为 100%。截图为本机 .local/real-test-0.png 和 .local/real-test-1.png。结论限于本次配置及样例。

## 后续优化方向 · 按需启用思考模式（仅记录，未实施）

可评估在普通字段映射时关闭思考，在复杂嵌套、候选歧义或规则冲突时开启思考，并考虑在模型设置中提供「自动、开启、关闭」选项。当前保留服务默认行为，本方向不列入本次验收范围。

使用 DeepSeek 官方 `deepseek-flash` 和同一组合成字段、提示词及工具定义，强制指定 `evaluate_retrieval`，仅改变 `thinking` 参数。三组均返回 HTTP 200，工具调用通过校验，问题 ID、检索结果和相关文档三项映射均正确。

| 思考模式 | 耗时（毫秒） | 推理 Token | 总 Token | 缓存命中 Token |
| --- | ---: | ---: | ---: | ---: |
| 默认（省略参数） | 1645 | 111 | 1078 | 640 |
| 显式开启 | 4386 | 895 | 1859 | 640 |
| 显式关闭 | 723 | 0 | 931 | 0 |

每组仅请求一次，样例简单且缓存命中情况不同。决定是否调整默认策略前，建议分场景重复测试，区分缓存命中情况，比较映射准确率、人工纠正率、响应耗时和用量。

## 待验证边界

- 人工验收不适用，当前由 Agent 验收。可按 README 的两份样例复核。未覆盖公网部署、其他浏览器或真实业务数据。
