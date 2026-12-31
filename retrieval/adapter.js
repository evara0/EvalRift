'use strict'

// One input row = one query. Nested hit paths are relative to an array item.
const Retrieval = (() => {
  const metrics = typeof module === 'undefined' ? { parseDataset, evaluate, mean } : require('./metrics')
  const check = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
  const present = (v) => v !== undefined && v !== null && v !== ''
  const read = (row, path) => {
    if (!path) return undefined
    if (!object(row)) return undefined
    if (Object.hasOwn(row, path)) return row[path]
    return path.split('.').reduce((o, p) => (object(o) && Object.hasOwn(o, p) ? o[p] : undefined), row)
  }
  function id(v) {
    check(
      Number.isSafeInteger(v) || (typeof v === 'string' && v && v === v.trim() && !/[\r\n]/.test(v)),
      'ID 缺失、含首尾空格或格式无效',
    )
    return String(v)
  }
  function csv(text) {
    const rows = []
    let row = [],
      cell = '',
      quoted = false,
      closed = false
    for (let i = 0; i <= text.length; i++) {
      const c = text[i] ?? '\n'
      if (quoted) {
        if (c !== '"') cell += c
        else if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else if (c === ',' || c === '\n' || c === '\r') {
        row.push(cell)
        cell = ''
        closed = false
        if (c !== ',') {
          if (row.length > 1 || row[0]) rows.push(row)
          row = []
          if (c === '\r' && text[i + 1] === '\n') i++
        }
      } else if (c === '"' && !cell && !closed) quoted = true
      else {
        check(!closed && c !== '"', 'CSV 引号格式错误')
        cell += c
      }
    }
    check(!quoted, 'CSV 引号未闭合')
    const keys = rows.shift()?.map((k) => k.trim())
    check(keys?.every(Boolean) && new Set(keys).size === keys.length, 'CSV 表头为空或重复')
    return rows.map((values, i) => {
      check(values.length === keys.length, 'CSV 第 ' + (i + 2) + ' 条列数不符')
      return Object.fromEntries(keys.map((k, j) => [k, values[j]]))
    })
  }
  function parse(text, name = 'input.jsonl') {
    text = text.replace(/^\uFEFF/, '')
    let rows
    if (/\.csv$/i.test(name)) rows = csv(text)
    else if (text.trimStart().startsWith('[')) rows = JSON.parse(text)
    else
      rows = text.split(/\r?\n/).flatMap((line, i) => {
        if (!line.trim()) return []
        try {
          return [JSON.parse(line)]
        } catch {
          throw Error('第 ' + (i + 1) + ' 行 JSON 无效')
        }
      })
    check(rows.length && rows.every(object), '请提供非空的记录数组或逐行对象')
    return rows
  }
  function fields(rows) {
    const keys = new Set()
    function walk(o, base = '', level = 0) {
      if (!object(o) || level > 5) return
      for (const [k, v] of Object.entries(o)) {
        keys.add(base + k)
        if (!/qrels|grades|judgments|ground_truth|标注/i.test(k)) walk(v, base + k + '.', level + 1)
      }
    }
    for (const row of rows) walk(row)
    return [...keys]
  }
  const aliases = {
    query: ['query_id', 'case_id', 'id', 'request.case', '问题ID', '样本ID'],
    text: ['question', 'query', 'user_input', '问题', '用户提问'],
    docs: [
      'retrieved_doc_ids',
      'doc_ids',
      'document_ids',
      'docs',
      'hits',
      'data.records',
      '检索结果',
      '检索文档ID',
    ],
    grades: ['qrels', 'grades', 'ground_truth', '正确文档', '相关性标注'],
    binary: ['relevant_doc_ids', '相关文档ID'],
    labels: ['relevance_labels', 'labels', '相关性等级'],
    scores: ['retrieval_scores', 'scores', '检索分数'],
    document: ['segment.document_id', 'document_id', 'doc_id', 'document', 'id'],
    chunk: ['segment.id', 'chunk_id', 'chunk'],
    score: ['score', 'distance', 'similarity'],
  }
  function match(list, key) {
    for (const alias of aliases[key]) {
      const field = list.find((name) => name.toLowerCase() === alias.toLowerCase())
      if (field) return field
    }
    return ''
  }
  function itemFields(rows, docs) {
    function* items() {
      for (const row of rows) {
        for (const key of docs.split(',').filter(Boolean)) {
          let value
          try {
            value = decoded(read(row, key.trim()))
          } catch {
            // Defer malformed JSON to the adapter's row-specific error.
            continue
          }
          if (Array.isArray(value)) yield* value
        }
      }
    }
    return fields(items())
  }
  function suggest(rows, annotations) {
    const keys = fields(rows),
      gold = annotations ? fields(annotations) : keys
    const docs = match(keys, 'docs')
    const inner = itemFields(rows, docs)
    return {
      query: match(keys, 'query'),
      text: match(keys, 'text') || match(gold, 'text'),
      docs,
      annotationId: annotations ? match(gold, 'query') : '',
      grades: match(gold, 'grades'),
      binary: match(gold, 'binary'),
      labels: match(gold, 'labels'),
      scores: match(keys, 'scores'),
      document: match(inner, 'document'),
      chunk: match(inner, 'chunk'),
      score: match(inner, 'score'),
    }
  }
  const judgmentKeys = ['grades', 'binary', 'labels']
  function formats(mapping, hasItems) {
    const kinds = judgmentKeys.filter((key) => mapping[key])
    const result = hasItems
      ? 'items'
      : mapping.docs?.includes(',')
        ? 'columns'
        : !mapping.docs && mapping.labels && kinds.length === 1
          ? 'positions'
          : 'list'
    return { result, judgment: kinds.length > 1 ? 'mixed' : kinds[0] || 'grades' }
  }
  // Only the selected representations participate in validation and scoring.
  function activeMapping(values, result, judgment) {
    const m = { ...values }
    if (result === 'positions') {
      judgment = 'labels'
      m.docs = m.scores = ''
    }
    if (result !== 'items') m.document = m.chunk = m.score = ''
    else if (m.score) m.scores = ''
    if (result !== 'columns' && m.docs) m.docs = m.docs.split(',')[0]
    for (const key of judgmentKeys) if (judgment !== 'mixed' && judgment !== key) m[key] = ''
    return m
  }
  function decoded(v) {
    if (typeof v === 'string' && /^[\s]*[[{]/.test(v)) return JSON.parse(v)
    return v
  }
  function sequence(raw, keys, positions = false) {
    return keys.split(',').flatMap((key) => {
      const value = decoded(read(raw, key.trim()))
      check(present(value), '缺少列或值 ' + key)
      if (Array.isArray(value)) return value
      if (positions && typeof value === 'string')
        return value.split(/[,|;，；]/).map((s) => {
          check(s.trim() !== '', '位置标注含空位')
          return Number(s)
        })
      return [value]
    })
  }
  function judgments(raw, m) {
    const groups = ['grades', 'binary', 'labels'].filter((key) =>
      m[key]?.split(',').some((p) => present(read(raw, p.trim()))),
    )
    check(groups.length === 1, '每题只可选择一种有效标注，检查等级、二元和位置列')
    const [kind] = groups
    if (kind === 'labels')
      return { scope: 'returned', target: 'position', labels: sequence(raw, m.labels, true) }
    check(m.scope === 'complete', '仅在确认标注覆盖全部候选后才能使用文档标注')
    const qrels = Object.create(null)
    for (const key of m[kind].split(',')) {
      const value = decoded(read(raw, key.trim()))
      const binary = kind === 'binary'
      check(
        binary ? Array.isArray(value) : object(value),
        binary ? '二元列须为相关 ID 数组，等级对象请映射为 qrels' : '等级列须为文档 ID 到等级的对象',
      )
      const entries = binary ? value.map((v) => [v, 1]) : Object.entries(value)
      for (const [doc, grade] of entries) {
        const d = id(doc)
        check(!Object.hasOwn(qrels, d) || qrels[d] === grade, '标注冲突 ' + d)
        qrels[d] = grade
      }
    }
    return { scope: 'complete', target: 'document', qrels }
  }
  function project(record) {
    const { query, hits, judgments: j } = record
    const ranks = new Map()
    const docs = []
    for (const h of hits) {
      const key = h.document ?? h.rank
      if (!ranks.has(key)) {
        ranks.set(key, [])
        docs.push(h.document)
      }
      ranks.get(key).push(h.rank)
    }
    const input = { id: query.id, question: query.text }
    if (record.run.unit !== 'position') input.retrieved_doc_ids = docs
    if (j.scope === 'complete') input.qrels = j.qrels
    else input.relevance_labels = j.labels
    const [row] = metrics.parseDataset(JSON.stringify(input))
    return { ...row, record, ranks: [...ranks.values()] }
  }
  function adapt(rows, m, annotations, source = 'local') {
    const reference = new Map(),
      seen = new Set(),
      parents = new Map()
    const identity = m.identity ?? {}
    check(object(identity), '身份表应为 JSON 对象')
    for (const key of Object.keys(identity))
      check(
        ['documents', 'chunks', 'system', 'corpus', 'splitter', 'version'].includes(key),
        '身份表包含未知字段 ' + key,
      )
    const mapId = (type, v) => {
      if (!Object.hasOwn(identity, type)) return v
      const table = identity[type]
      check(object(table) && Object.hasOwn(table, v), '身份映射缺少 ' + v)
      return id(table[v])
    }
    annotations?.forEach((a, i) => {
      try {
        const q = id(read(a, m.annotationId))
        check(!reference.has(q), '标注 ID 重复 ' + q)
        reference.set(q, { a, i })
      } catch (e) {
        throw Error('标注第 ' + (i + 1) + ' 条 · ' + e.message)
      }
    })
    check(Array.isArray(rows) && rows.length, '没有检索结果记录')
    for (const path of [m.docs, m.scores].filter(Boolean).flatMap((s) => s.split(','))) {
      check(
        rows.some((row) => read(row, path.trim()) !== undefined),
        '结果中找不到列 ' + path,
      )
    }
    const records = rows.map((raw, i) => {
      try {
        const key = id(read(raw, m.query))
        check(!seen.has(key), '问题 ID 重复 ' + key)
        seen.add(key)
        const pair = annotations ? reference.get(key) : { a: raw, i }
        check(pair, '未配对的问题 ' + key)
        const j = judgments(pair.a, m)
        check(
          ![true, 'true', 1, '1'].includes(raw.truncated) && raw.depth !== 'truncated',
          '导出已截断，请补充完整的返回记录',
        )
        check(!['failed', 'error', 'timeout'].includes(raw.status), '本次检索执行失败，不能计作空返回')
        if (j.scope === 'complete') {
          for (const scope of [raw.annotation_scope, pair.a.annotation_scope]) {
            check(!scope || ['complete', '全部候选范围'].includes(scope), '原始标注范围与完整标注冲突')
          }
        }
        const docsPresent = m.docs?.split(',').some((key) => read(raw, key.trim()) !== undefined)
        const items = docsPresent ? sequence(raw, m.docs) : null
        check(items || j.scope === 'returned', '需要按排名排列的文档 ID')
        check(
          !m.chunk || (m.document && items && j.scope === 'complete'),
          '片段折叠需要父文档和完整文档标注，不能复用位置等级',
        )
        const scores = m.scores?.split(',').some((key) => present(read(raw, key.trim())))
          ? sequence(raw, m.scores)
          : null
        const count = items?.length ?? j.labels.length
        check(!scores || scores.length === count, '分数数量与返回数量不一致')
        check(!j.labels || count === j.labels.length, '文档数量与位置标注不一致')
        const unique = new Set()
        const hits = Array.from({ length: count }, (_, index) => {
          const hit = { rank: index + 1 },
            item = items?.[index]
          if (items) {
            hit.externalDocument = id(m.document ? read(item, m.document) : item)
            hit.document = mapId('documents', hit.externalDocument)
            if (m.chunk) {
              hit.externalChunk = id(read(item, m.chunk))
              hit.chunk = mapId('chunks', hit.externalChunk)
              check(
                !parents.has(hit.chunk) || parents.get(hit.chunk) === hit.document,
                '片段父文档冲突 ' + hit.chunk,
              )
              parents.set(hit.chunk, hit.document)
            }
            const target = hit.chunk ?? hit.document
            check(!unique.has(target), '重复命中 ' + target)
            unique.add(target)
          }
          if (m.score || scores) {
            check(!(m.score && scores), '只选择一种分数来源')
            const value = scores ? scores[index] : read(item, m.score)
            check(
              (typeof value === 'number' || (typeof value === 'string' && value.trim())) &&
                Number.isFinite(Number(value)),
              '第 ' + hit.rank + ' 位分数无效',
            )
            const kind = ['distance', 'similarity'].includes(m.kind) ? m.kind : 'other'
            hit.score = {
              value: Number(value),
              kind,
              direction: kind === 'distance' ? 'lower' : kind === 'similarity' ? 'higher' : 'unknown',
            }
          }
          return hit
        })
        const unit = m.chunk ? 'chunk' : items ? 'document' : 'position'
        const run = {
          system: id(identity.system || 'local'),
          id: source,
          corpus: id(identity.corpus || source),
          unit,
          depth: 'finished',
        }
        if (m.chunk) run.splitter = id(identity.splitter || source)
        const tag = source + '#' + (i + 1)
        return project({
          schemaVersion: '1.0',
          query: { dataset: source, id: key, text: String(read(raw, m.text) ?? read(pair.a, m.text) ?? '') },
          run,
          hits,
          judgments: { version: source, ...j },
          source: {
            template: 'mapping@1',
            identityMap: id(identity.version || source),
            results: tag,
            annotations: annotations ? source + '-gold#' + (pair.i + 1) : tag,
          },
        })
      } catch (e) {
        throw Error('结果第 ' + (i + 1) + ' 条 · ' + e.message)
      }
    })
    for (const q of reference.keys()) check(seen.has(q), '标注没有配对的检索结果 ' + q)
    return records
  }
  return { parse, fields, itemFields, match, suggest, formats, activeMapping, adapt, project, aliases, read, decoded }
})()
if (typeof module !== 'undefined') module.exports = Retrieval
