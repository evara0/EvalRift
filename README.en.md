# EvalRift

[简体中文](README.md) · [Contributing](CONTRIBUTING.md) · [Apache-2.0](LICENSE)

Evaluate ranked RAG retrieval results locally against existing relevance judgments. Inspect which documents made the cutoff, which ranked below it, and which never appeared in the returned list.

![EvalRift showing six synthetic queries at Top 3 in its Chinese interface](docs/images/retrieval-overview.png)

## Quick start

[Try EvalRift online](https://evara0.github.io/EvalRift/) with the sample data or your own files. Evaluation runs in your browser. The hosted assistant supports local commands only.

Download and extract the repository, then open `retrieval/index.html` in Chrome. The interface is in Chinese. The bundled examples run offline without installing packages or configuring a model.

Expand question `#012`. Its second relevant document is ranked fourth. Switch from Top 3 to Top 5 to see recall rise from 50% to 100%. Changing K reuses the same retrieval results.

To run the optional local server, use Node.js 22+ from the repository root.

```sh
node server.js
```

Open [http://127.0.0.1:7317](http://127.0.0.1:7317). Set `PORT` to change the port.

## Try your data

Use **导入数据** (Import) and **选择检索结果** (Choose results). Import UTF-8 JSONL, a JSON array, or CSV with headers, up to 5 MiB per file. Supply one row per query, with results in rank order. You can join a second judgments file by query ID.

Try [this one-row example](contracts/retrieval/projected.jsonl). Confirm the complete judgment scope (**确认覆盖全部相关文档**) and select **确认映射并评估** (Confirm and evaluate). At Top 3, precision is 66.7% and recall is 100%.

- Use `qrels` for graded judgments or `relevant_doc_ids` for binary judgments. Only confirm completeness if the full relevant set is known.
- Use `relevance_labels` for judgments tied to returned positions. This supports Hit Rate, Precision and MRR. Recall, MAP and nDCG are unavailable.
- With complete judgments, nDCG also requires at least K results. **全部指标** (All metrics) shows the eligible query count for each metric.

## Optional model and privacy

Local commands are enabled by default. To use a model, set `EVALRIFT_BASE_URL` and `EVALRIFT_MODEL` in the server environment, and `EVALRIFT_API_KEY` if required. The server appends `/chat/completions` to the base URL. Use a tool-capable endpoint over HTTPS or a local loopback service.

The assistant can call only `evaluate_retrieval`. Calculations run in the browser. The model receives your instruction, top-level field names and K. Avoid sensitive inputs. Mapping changes require confirmation. Reloading clears the current dataset. Downloaded reports can contain original queries and identifiers.

## Tests

```sh
node --test navigation.test.js retrieval/metrics.test.js retrieval/retrieval.test.js contracts/retrieval/examples.test.js
```

## License

EvalRift uses the [Apache License 2.0](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for the MIT-licensed OpenSpec skills.
