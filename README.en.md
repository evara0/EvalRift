# EvalRift

[简体中文](README.md) · [Contributing](CONTRIBUTING.md) · [Apache-2.0](LICENSE)

Evaluate ranked RAG retrieval results locally against existing relevance judgments. Inspect which documents made the cutoff, which ranked below it, and which never appeared in the returned list.

![EvalRift showing six synthetic queries at Top 3 in its Chinese interface](docs/images/retrieval-overview.png)

## Quick start

Download and extract the repository, then open `retrieval/index.html` in Chrome. The interface is in Chinese. The bundled examples run offline without installing packages or configuring a model.

Expand question `#012`. Its second relevant document is ranked fourth. Switch from Top 3 to Top 5 to see recall rise from 50% to 100%. Changing K reuses the same retrieval results.

To run the optional local server, use Node.js 22+ from the repository root.

```sh
node server.js
```

Open [http://127.0.0.1:7317](http://127.0.0.1:7317). Set `PORT` to change the port.

## Try your data

Drop a results file onto the page, then drop optional judgments into the second box. You can also click either box to pick a file. Select 提交文件 (Submit files) to start local processing.

Use **导入数据** (Import) and **选择检索结果** (Choose results). Import Excel (.xlsx, .xls), Parquet (.parquet), UTF-8 JSONL, a JSON array, or CSV with headers, up to 5 MiB per file. Supply one row per query, with results in rank order. You can join a second judgments file by query ID.

A single worksheet opens automatically. In the [multi-sheet example](contracts/retrieval/files/paired.xlsx), select 检索结果 for results and 标注 for judgments. Check the column names, then choose 继续映射. Sheets are never concatenated. The [matching Parquet example](contracts/retrieval/files/queries.parquet) has the same two queries.

Try [this one-row example](contracts/retrieval/projected.jsonl). Select **确认映射并评估** (Confirm and evaluate). At Top 3, precision is 66.7% and recall is 100%.

- Use `qrels` for graded judgments or `relevant_doc_ids` for binary judgments. Both formats assume a complete set of relevant documents. Unlisted documents count as irrelevant.
- Use `relevance_labels` for judgments tied to returned positions. This supports Hit Rate, Precision and MRR. Recall, MAP and nDCG are unavailable.
- With complete judgments, nDCG also requires at least K results. **全部指标** (All metrics) shows the eligible query count for each metric.

## Optional model and privacy

On the local Node server, open 模型设置 in the header or assistant panel. Test with synthetic field names and save to apply immediately. Settings override the startup environment for the running service. Opting into persistence stores a plaintext key in `.local/model-settings.json`. Reset removes the override and restores the startup configuration.

Local commands are enabled by default. To use a model, set `EVALRIFT_BASE_URL` and `EVALRIFT_MODEL` in the server environment, and `EVALRIFT_API_KEY` if required. The server appends `/chat/completions` to the base URL. Use a tool-capable endpoint over HTTPS or a local loopback service.

The assistant can call only `evaluate_retrieval`. Calculations run in the browser. Chat sends the instruction, top-level field names and K. Smart mapping sends field paths, types, structure, rule candidates and up to eight relevant correction summaries when you click the button with a model configured. Review field names before sharing. Mapping changes require confirmation. Reloading clears the dataset. Successful manual corrections persist in IndexedDB for this browser origin. Disable or clear them under 映射记忆. Downloaded reports can contain original queries and identifiers.

For local configuration, copy [.env.example](.env.example) to `.env`, fill it in privately and start with `node --env-file=.env server.js`. Without a model, the same mapping UI uses local rules and saved corrections.

## Tests

```sh
node --test navigation.test.js retrieval/*.test.js contracts/retrieval/*.test.js
```

## License

EvalRift uses the [Apache License 2.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for the MIT-licensed OpenSpec skills.
