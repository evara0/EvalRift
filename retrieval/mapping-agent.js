'use strict'

// Only the numbered field descriptors leave the browser. Values stay in the local closures.
const MappingAgent = (() => {
  const adapter = typeof module === 'undefined' ? Retrieval : require('./adapter')
  const { slots } = typeof module === 'undefined' ? RetrievalTool : require('./tool')
  const extra = {
    query: ['request_no', 'qid', 'question_id', 'request_id', 'request.id'],
    text: ['input_content', 'query_text', 'prompt'],
    docs: ['search_results', 'results', 'retrieved', 'matches'],
    document: ['parent_id', 'parent_document_id', 'doc_key'],
    chunk: ['segment_id', 'chunk_code', 'passage_id'],
    score: ['relevance_score', 'sim'],
    binary: ['expected_documents', 'gold_doc_ids'],
    grades: ['judgments', 'relevance_grades'],
    labels: ['position_labels'],
  }
  const hit = ['document', 'chunk', 'score']
  const judgments = ['grades', 'binary', 'labels']
  const present = (v) => v !== undefined && v !== null && v !== ''
  const identifier = (v) =>
    Number.isSafeInteger(v) || (typeof v === 'string' && v && v.trim() === v && !/[\r\n]/.test(v))
  const numeric = (v) =>
    (typeof v === 'number' || (typeof v === 'string' && v.trim())) && Number.isFinite(Number(v))
  const grade = (v) => Number.isInteger(v) && v >= 0 && v <= 100
  function decode(v) {
    try {
      return adapter.decoded(v)
    } catch {
      return v
    }
  }
  function type(v) {
    if (!Array.isArray(v)) return typeof v
    if (!v.length) return 'empty[]'
    return v.every((x) => x && typeof x === 'object') ? 'object[]' : 'value[]'
  }
  function profile(raw, gold) {
    const fields = []
    const values = []
    function scan(rows, role, parent = -1, base = '', depth = 0) {
      if (!rows.length || fields.length >= 100) return
      const sample = rows
        .slice(0, 30)
        .map((r) => (base ? adapter.read(r, base.slice(0, -1)) : r))
        .filter(Boolean)
      const keys = new Set(sample.flatMap((r) => Object.keys(r)))
      for (const key of keys) {
        if (fields.length >= 100) break
        const path = base + key
        if (!key.trim() || path.length > 128 || /[,\r\n]/.test(path)) continue
        // Free text may itself look like JSON. Never interpret question text as a field tree.
        const text = [...adapter.aliases.text, ...extra.text].some(
          (name) => name.toLowerCase() === key.toLowerCase(),
        )
        const all = rows.map((r) => {
          const value = adapter.read(r, path)
          return text ? value : decode(value)
        })
        const data = all.filter(present)
        if (!data.length) continue
        const types = new Set(data.map(type))
        if (types.size > 1) types.delete('empty[]')
        const kind = types.size === 1 ? [...types][0] : 'mixed'
        const id = fields.length
        fields.push({
          role,
          parent,
          path,
          kind,
          complete: data.length === all.length,
          unique: data.every(identifier) && new Set(data.map(String)).size === data.length,
        })
        values.push(all)
        if (!text && kind === 'object[]' && role === 'result') {
          scan(data.flat().filter(Boolean), 'hit', id)
        }
        // Grade dictionaries have dynamic document keys. Never traverse numeric maps.
        if (
          !text &&
          kind === 'object' &&
          depth < 4 &&
          !/qrels|grades|judgment|ground_truth|标注/i.test(key)
        ) {
          const objects = data.slice(0, 30)
          const nested = Object.keys(objects[0])
          if (
            nested.length &&
            objects.every((o) => Object.keys(o).length === nested.length) &&
            nested.every((k) => objects.every((o) => Object.hasOwn(o, k))) &&
            objects.some((o) => Object.values(o).some((v) => !numeric(v)))
          ) {
            scan(rows, role, parent, path + '.', depth + 1)
          }
        }
      }
    }
    scan(raw, 'result')
    if (gold) scan(gold, 'gold')
    const annotation = gold ? 'gold' : 'result'
    function matches(key, f, docs) {
      if (hit.includes(key)) return f.role === 'hit' && f.parent === docs
      if (key === 'annotationId') return f.role === 'gold'
      if (judgments.includes(key)) return f.role === annotation
      return key === 'text' ? f.role !== 'hit' : f.role === 'result'
    }
    function find(key, path, docs) {
      return fields.findIndex((f) => f.path === path && matches(key, f, docs))
    }
    const rules = {},
      ambiguous = new Set()
    for (const key of Object.keys(slots)) {
      const name = key === 'annotationId' ? 'query' : key
      const names = [...(extra[name] || []), ...adapter.aliases[name]]
      const candidates = names.flatMap((alias) =>
        fields.flatMap((f, i) =>
          matches(key, f, rules.docs) && f.path.toLowerCase() === alias.toLowerCase() ? [i] : [],
        ),
      )
      if (candidates.length) rules[key] = candidates[0]
      if (candidates.length > 1 && !['document', 'query', 'annotationId'].includes(key)) ambiguous.add(key)
      if (candidates.filter((i) => fields[i].path !== 'id').length > 1) ambiguous.add(key)
    }
    if (rules.query === undefined && rules.text !== undefined && !ambiguous.has('text')) {
      const text = fields[rules.text]
      if (text.role === 'result' && text.complete && text.unique && text.kind === 'string' &&
          values[rules.text].every(identifier)) {
        rules.query = rules.text
        delete rules.text
      }
    }
    const shape = fields.map((f) => [f.role, fields[f.parent]?.path || '', f.path, f.kind])
    const signature = JSON.stringify([1, Boolean(gold), shape.sort()])
    if (rules.document !== undefined && rules.chunk === undefined && fields[rules.document].path !== 'id') {
      const id = find('chunk', 'id', rules.docs)
      if (id >= 0) rules.chunk = id
    }
    return { fields, rules, ambiguous, values, matches, find, signature, paired: Boolean(gold) }
  }

  function recommend(p, model = [], memories = []) {
    const { fields, values, matches, rules } = p
    const choices = {}
    const omissions = []
    for (const key of Object.keys(slots)) {
      const remote = model.find((x) => x.key === key)
      const history = memories.filter(
        (x) =>
          x.key === key &&
          matches(key, fields[x.field], choices.docs?.id) &&
          (!x.omit || (remote?.field ?? rules[key]) === x.field),
      )
      history.sort((a, b) => Number(a.omit) - Number(b.omit))
      const memory = history[0]
      const id = memory?.field ?? remote?.field ?? rules[key]
      const f = fields[id]
      if (!f || !matches(key, f, choices.docs?.id)) continue
      if (memory?.omit && history.length === 1 && (remote?.field ?? rules[key]) === id) {
        omissions.push({
          key,
          id,
          path: '',
          parent: fields[f.parent]?.path,
          source: '记忆',
          origin: 'memory',
          reason: '曾手动移除 ' + f.path,
          warning: '请确认是否留空',
        })
        continue
      }
      const source = memory ? '记忆' : remote ? '模型' : '规则'
      const reason = memory ? '历史纠正 ' + memory.count + ' 次' : remote?.reason || '字段名符合' + slots[key]
      const item = { key, id, path: f.path, parent: fields[f.parent]?.path, source, reason, warning: '' }
      if (memory) item.origin = 'memory'
      else if (!remote) item.origin = 'rule'
      else if (rules[key] === undefined) item.origin = 'supplement'
      else if (rules[key] === id) item.origin = 'agreement'
      else {
        item.origin = 'difference'
        const describe = (field) => {
          const parent = fields[field.parent]
          const prefix = p.paired ? (field.role === 'gold' ? '标注 · ' : '结果 · ') : ''
          return prefix + (parent ? parent.path + '[].' : '') + field.path
        }
        item.rulePath = describe(fields[rules[key]])
        item.modelPath = describe(f)
      }
      if (memory && history.some((x) => x.field !== id || x.omit !== memory.omit))
        item.warning =
          '历史纠正冲突，可选 ' + history.map((x) => (x.omit ? '留空' : fields[x.field].path)).join('、')
      else if (memory && !memory.trusted) item.warning = '来源未知或结构有变化'
      else if (!memory && remote && remote.confidence !== 'high') item.warning = '模型建议核对'
      else if (!memory && p.ambiguous.has(key)) item.warning = '存在多个候选字段'
      choices[key] = item
    }
    const data = (key) => values[choices[key]?.id] || []
    const warn = (keys, msg) => {
      for (const key of keys) if (choices[key]) choices[key].warning = msg
    }
    const ids = ['query', 'annotationId', 'document', 'chunk']
    for (const item of Object.values(choices)) {
      const { key, id, path } = item
      const f = fields[id]
      const list = data(key).filter(present)
      if (!f.complete && !judgments.includes(key)) warn([key], '存在空值')
      if (ids.includes(key) && !list.every(identifier)) warn([key], '标识符格式异常')
      if (['query', 'annotationId'].includes(key) && !f.unique) warn([key], '编号不唯一')
      if (key === 'text' && f.kind !== 'string') warn([key], '请核对文本类型')
      if (key === 'chunk' && path === 'id' && item.source === '规则') warn([key], '请确认通用 ID 是否为片段')
      if (key === 'docs' && !list.every(Array.isArray)) warn([key], '请核对排名顺序')
      if (key === 'docs' && f.kind === 'value[]' && !list.every((v) => v.every(identifier)))
        warn([key], '文档 ID 格式异常')
      if (key === 'grades' && !list.every((v) => type(v) === 'object' && Object.values(v).every(grade)))
        warn([key], '需要文档到等级的映射')
      if (key === 'binary' && !list.every((v) => Array.isArray(v) && v.every(identifier)))
        warn([key], '需要相关文档 ID 数组')
      if (key === 'score' && !list.every(numeric)) warn([key], '需要数值型分数')
      if (
        ['labels', 'scores'].includes(key) &&
        !list.every((v) => Array.isArray(v) && v.every(key === 'labels' ? grade : numeric))
      )
        warn([key], '请核对数组类型与数值')
      if (judgments.includes(key) && /score|similarity|distance|分数/i.test(path))
        warn([key], '检索分数不能代替标注')
    }
    let pairs = data('query').map((_, i) => i)
    if (p.paired) {
      const index = new Map(data('annotationId').map((v, i) => [String(v), i]))
      pairs = data('query').map((v) => index.get(String(v)))
      if (
        pairs.length !== index.size ||
        data('annotationId').length !== index.size ||
        pairs.includes(undefined) ||
        new Set(pairs).size !== pairs.length ||
        !choices.query ||
        !choices.annotationId
      )
        warn(['query', 'annotationId', ...judgments], '问题 ID 未一一配对')
    }
    const refs = judgments.map(data)
    if (
      refs.some((a) => a.length) &&
      Array.from(
        { length: Math.max(...refs.map((a) => a.length)) },
        (_, i) => refs.filter((a) => present(a[i])).length,
      ).some((n) => n !== 1)
    )
      warn(judgments, '每题需要一种有效标注')
    if (choices.scores && choices.score) warn(['scores', 'score'], '只能使用一种分数来源')
    if (choices.query && choices.query.id === choices.text?.id)
      warn(['query', 'text'], '问题编号与文本使用同一字段')
    if (choices.docs && judgments.some((key) => choices[key]?.id === choices.docs.id))
      warn(['docs', ...judgments], '检索结果不能兼作标注')
    if (choices.scores && judgments.some((key) => choices[key]?.id === choices.scores.id))
      warn(['scores', ...judgments], '检索分数不能代替标注')
    if (choices.chunk && (!choices.document || choices.labels))
      warn(['chunk', 'labels'], '片段需要父文档与文档标注')
    if (choices.document && choices.document.id === choices.chunk?.id)
      warn(['document', 'chunk'], '文档和片段使用了同一字段')
    if (choices.docs && fields[choices.docs.id].kind === 'object[]' && !choices.document)
      warn(['docs'], '还需选择项内父文档 ID')
    if (choices.docs && fields[choices.docs.id].kind === 'mixed') warn(['docs'], '检索结果类型不一致')
    const parents = new Map()
    data('docs').forEach((docs, i) => {
      if (!Array.isArray(docs)) return
      for (const key of ['labels', 'scores']) {
        const seq = data(key)[key === 'labels' ? pairs[i] : i]
        if (present(seq) && seq.length !== docs.length) warn([key], '数量与排名不一致')
      }
      const seen = new Set()
      for (const row of docs) {
        const doc = choices.document ? adapter.read(row, choices.document.path) : row
        const part = choices.chunk && adapter.read(row, choices.chunk.path)
        if (choices.chunk && parents.has(String(part)) && parents.get(String(part)) !== String(doc))
          warn(['document', 'chunk'], '片段父文档冲突')
        if (choices.chunk) parents.set(String(part), String(doc))
        const id = String(part ?? doc)
        if (seen.has(id)) warn(choices.document ? ['document', 'chunk'] : ['docs'], '单题命中标识重复')
        seen.add(id)
      }
    })
    return [...Object.values(choices), ...omissions]
  }
  function payload(p, memories = []) {
    return {
      mode: 'recommend',
      fields: p.fields,
      rules: Object.entries(p.rules).map(([key, field]) => ({ key, field })),
      memories: memories.slice(0, 8).map(({ key, field, previous, omit, count, trusted }) => ({
        key,
        field,
        previous,
        omit,
        count,
        trusted,
      })),
    }
  }
  return { profile, recommend, payload, hit, judgments }
})()
if (typeof module !== 'undefined') module.exports = MappingAgent
