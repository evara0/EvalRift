# EvalRift · 见微

[English](README.en.md) · [输入与计分](docs/first-release.md) · [贡献指南](CONTRIBUTING.md) · [Apache-2.0](LICENSE)

EvalRift 是一个在浏览器里运行的 **RAG 检索质量评估工具**。导入已有的检索结果和相关性标注，就能查看每个问题命中了哪些文档、哪些排在 Top K 之外、哪些根本没有返回。

例如，问「退款到账需要多久？」时，两篇相关文档分别排在第 1 和第 4 位。把 Top 3 切换到 Top 5，就能看到该题召回率从 50% 升到 100%。这只改变评估截断位置，不会重新发起检索。

![EvalRift 检索质量评估，使用六条合成问题展示 Top 3 指标和逐题排名](docs/images/retrieval-overview.png)

## 快速试用

[在线体验 EvalRift](https://evara0.github.io/EvalRift/) · 直接使用合成示例或导入自己的文件。评估在浏览器内完成，在线版助手仅支持本地指令。

下载并解压仓库，或克隆到本地。用 Chrome 打开本地的 `retrieval/index.html`，无需安装依赖、联网或配置模型。GitHub 文件预览只显示源码。

1. 在「问题明细」中展开 `#012`，找到排在第 4 的「到账时限」。
2. 切换至 **Top 5**，该题召回率变为 100%。筛选「未命中」，应只剩下返回空列表的 `#074`。
3. 在「导入数据」中下载模板，或选择「试用片段示例」。检查映射，观察同一文档的两个片段如何合并为一个排名。

也可以用 **Node.js 22+** 从项目根目录启动本地服务。

```sh
node server.js
```

打开 [http://127.0.0.1:7317](http://127.0.0.1:7317)。服务只监听本机，端口可通过 `PORT` 环境变量调整。

## 导入自己的结果

支持 UTF-8 JSONL、JSON 数组和 CSV，每份文件最大 5 MiB。每个问题占一条记录，按实际排名提供完整的返回列表。标注可放在同一行，也可以从另一份文件按问题 ID 配对。

将下面一行保存为 `sample.jsonl`，或直接使用仓库里的[同一份样例](contracts/retrieval/projected.jsonl)。

```json
{"id":"012","question":"退款多久能到账？","retrieved_doc_ids":["D1","D3","D2"],"qrels":{"D1":1,"D2":2,"D3":0}}
```

选择「导入数据 → 选择检索结果」，核对字段，选择「确认覆盖全部相关文档」，再点击「确认映射并评估」。此例 Top 3 命中两篇，精确率为 66.7%，召回率为 100%。**仅当相关集合确实完整时才选择该范围。**

| 已有标注 | 输入字段 | 可计算指标 |
| --- | --- | --- |
| 完整的分级标注 | `qrels`，文档 ID 到等级的映射 | Hit Rate、Precision、Recall、MRR、nDCG、MAP |
| 完整的相关文档列表 | `relevant_doc_ids`，文档 ID 数组 | 同上，相关文档等级按 1 计算 |
| 仅标注已返回的位置 | `relevance_labels`，按排名排列的等级数组 | Hit Rate、Precision、MRR |

每题只使用一种标注。完整标注下，返回数不足 K 时跳过该题的 nDCG。点击「全部指标」可查看每项指标的适用题数。分数诊断、自动标注和生成答案评估不在当前范围内。

## 数据与隐私

- 导入和计分在浏览器内完成，刷新会恢复合成样例。导出的 JSON 包含原始问题、文档 ID、映射和逐题结果，请妥善保管。
- 默认使用本地指令。只有配置并启用模型服务后，助手指令、顶层字段名和 K 才会发往该服务。请勿在指令中粘贴密钥或私有数据。详见[安全说明](SECURITY.md)。

## 模型 Agent

默认是本地指令解析，支持 Top K、筛选、定位、字段赋值（如 `query=case_id docs=results`）和文档身份建议（如 `x → D1`）。映射只填草案，不会自动确认。没有模型时不提供任意自然语言理解。

如有兼容 Chat Completions 且支持 tools 的模型服务，在启动 Node 前设置进程环境变量。密钥由本机凭据系统或进程环境注入，不要写入代码或页面。

| 变量 | 含义 |
| --- | --- |
| EVALRIFT_BASE_URL | 模型 API 根地址，含版本路径，例如本地服务 http://127.0.0.1:8000/v1。程序追加 /chat/completions，非本机服务要求 HTTPS |
| EVALRIFT_MODEL | 服务中支持工具调用的模型名 |
| EVALRIFT_API_KEY | 可选的 Bearer 密钥 |

重新启动服务后从 HTTP 地址打开页面，助手应显示「模型 Agent」。每次发送指令时，服务将指令、顶层字段名和 K 发给配置的模型。请先确认字段名和指令可共享。模型只负责选择一次工具操作，浏览器校验参数并根据实际计算结果生成反馈。程序不会自动附上数据行、身份表或历史对话。你在指令中输入的内容会原样发送。不支持多工具链或后台任务。

## 文档与开发

- [输入与计分约定](docs/first-release.md) 包含多列适配、片段去重、标注约束和指标公式。
- [领域设计](docs/retrieval-ontology.md)、[标准记录 Schema](contracts/retrieval/v1.schema.json) 和[来源样例](contracts/retrieval/examples.json) 说明身份与原始排名的对应关系。导出报告的 `records` 数组逐项对应 v1，整份报告不作为原始数据导入。
- [贡献指南](CONTRIBUTING.md) 包含测试、OpenSpec 流程和新功能导航接入方法。

在项目根目录运行回归测试，无需模型密钥。

```sh
node --test navigation.test.js retrieval/metrics.test.js retrieval/retrieval.test.js contracts/retrieval/examples.test.js
```

## 许可证

EvalRift 采用 [Apache License 2.0](LICENSE)。OpenSpec 生成的技能文件保留原有 MIT 许可，详见[第三方许可说明](THIRD_PARTY_NOTICES.md)。
