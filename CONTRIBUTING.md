# 参与 EvalRift

先阅读[输入与计分约定](docs/first-release.md)。涉及指标的讨论，请给出能手算的最小样例，注明截断位置 K、标注覆盖范围和文档粒度。

开发前请阅读 [AGENTS.md](AGENTS.md)，为每个任务新建独立 worktree。提交时记录开发者与 Agent 的关键交互、决策及其与开发主线的关系。

## 本地开发

项目使用原生 HTML、CSS、JavaScript 和 Node.js 内置模块。使用 Node.js 22 或更高版本，无需执行 `npm install`。

```sh
node server.js
```

打开 [本地页面](http://127.0.0.1:7317/)。常规开发可用内置合成数据和本地指令，不需要真实模型或外部数据。离线模式可直接打开本地 `retrieval/index.html`。

| 位置 | 职责 |
| --- | --- |
| `retrieval/files.js` | 本地文件分派、Excel 工作表和 Parquet 记录读取 |
| `retrieval/adapter.js` | 文件解析、列映射、身份核对和排名投影 |
| `retrieval/metrics.js` | 逐题计算和适用样本汇总 |
| `retrieval/tool.js` | 单工具参数校验、本地指令和评估动作 |
| `retrieval/app.js` | 导入、映射确认、明细展示和导出 |
| `server.js` | 本地静态资源与可选模型接口 |
| `contracts/retrieval/` | 标准记录 Schema、数据样例与契约测试 |

仅在更新离线解析库时执行以下命令。请一起检查锁文件、`retrieval/vendor/` 下的构建产物与第三方许可声明。

```sh
npm ci --prefix tools/readers --ignore-scripts
npm run build --prefix tools/readers
```

## 功能目录

顶部「功能目录」按组展示已上线的页面，窄屏包含本页导航。页内切换「指标概览」「问题明细」不会重载数据。当前版本只提供检索质量评估。

接入新页面时，在 [navigation.js](navigation.js) 的 pages 数组中添加一项。id 必须与项目根目录下的功能文件夹同名，group 为分组，title 为链接名称，assets 只列出该目录内允许公开访问的脚本和样式文件，sections 可选，每项 id 对应页面内可定位的元素。服务使用同一份清单公开各模块的 index.html 和所列资源，重启服务后生效。不要注册配置、密钥或测试文件。

参考 [检索页](retrieval/index.html)，在页面顶部工具栏内加入 `<nav data-navigation="功能目录名" aria-label="项目导航"></nav>`，引用 `../navigation.css` 和 `../navigation.js`。给页内锚点设置 `tabindex="-1"` 和顶部滚动间距。离线模式和本地服务均使用相同的目录结构。

## 验证改动

```sh
node --test navigation.test.js retrieval/*.test.js contracts/retrieval/*.test.js
```

- 修改适配或计分逻辑时，请增加成功与失败样例。重点核对重复 ID、片段归属、等级 0、位置错位、空返回、短返回和标注范围。
- 修改页面时，请同时检查桌面和窄屏。展开 `#012`，切换 Top 3 和 Top 5，确认召回率分别为 50% 和 100%。筛选结果不应改变汇总。
- 涉及模型时，优先使用模拟接口。说明测试环境，区分模拟调用和真实服务结果。
- 新能力或计分语义变更请同步维护项目的 OpenSpec 变更和验收场景。使用 OpenSpec CLI 验证 `openspec validate --all --strict --no-interactive`。普通运行和 Node 测试无需安装 OpenSpec。

## 提交反馈或合并请求

请说明要解决的问题、改动范围、复现步骤和验证结果。页面改动可附合成数据截图。不要上传真实评估集、完整报告、密钥或内部地址。涉及潜在漏洞时请先阅读[安全说明](SECURITY.md)。
