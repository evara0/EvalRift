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
  function inspectHits(rows, paths) {
    const items = []
    const starts = []
    for (const row of rows) {
      const start = items.length
      for (const path of paths) {
        let value
        try { value = decoded(read(row, path)) } catch { continue }
        if (Array.isArray(value)) {
          for (const item of value) if (object(item)) items.push(item)
        }
      }
      if (items.length > start) starts.push(start)
    }
    if (!items.length) return null
    const candidates = fields(items).filter((path) => items.every((item) => {
      const value = read(item, path)
      return (typeof value === 'string' && value.trim() !== '') || typeof value === 'number'
    }))
    const matches = (names) => candidates.filter((path) => names.includes(path.toLowerCase()))
    const documents = matches([...aliases.document, 'parent_id', 'parent_document_id', 'doc_key', 'source_doc'])
    const specific = documents.filter((path) => path.toLowerCase() !== 'id')
    const docs = specific.length ? specific : documents
    const chunks = matches([...aliases.chunk, 'segment_id', 'chunk_code', 'passage_id'])
    const scores = matches([...aliases.score, 'relevance_score', 'sim'])
    const repeated = docs.length === 1 && !chunks.length && starts.some((start, i) => {
      const end = starts[i + 1] ?? items.length
      const seen = new Set()
      for (let j = start; j < end; j++) {
        const key = String(read(items[j], docs[0]))
        if (seen.has(key)) return true
        seen.add(key)
      }
      return false
    })
    const validScore = scores.length === 1 && items.every((item) => Number.isFinite(Number(read(item, scores[0]))))
    return {
      candidates,
      document: docs.length === 1 ? docs[0] : '',
      chunk: chunks.length === 1 ? chunks[0] : '',
      score: validScore ? scores[0] : '',
      repeated,
      ambiguous: docs.length !== 1 || chunks.length > 1 || (scores.length > 0 && !validScore) || repeated,
    }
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
  function inferJudgment(rows, path) {
    let kind = ''
    for (const row of rows) {
      const raw = read(row, path)
      if (!present(raw)) continue
      let value
      try { value = decoded(raw) } catch { return '' }
      let next
      if (object(value)) next = 'grades'
      else if (Array.isArray(value)) {
        if (!value.length) continue
        // Numeric IDs and per-rank grades share the same array representation.
        if (value.every((item) => typeof item === 'number' || /^\d+$/.test(String(item)))) continue
        next = 'binary'
      } else if (typeof value === 'string' && /^\d+(?:\s*[,|;，；]\s*\d+)+$/.test(value.trim())) next = 'labels'
      else return ''
      if (kind && kind !== next) return ''
      kind = next
    }
    return kind
  }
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
        check(!seen.has(key), '问题关联键重复 ' + key)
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
  // Each source carries its own field mapping. Normalize fields before joining by ID.
  function mergeSources(sources) {
    const combined = new Map()
    const usable = (v) => v !== undefined && v !== null && v !== ''
    const canonical = (value) => {
      try { value = decoded(value) } catch { /* Leave non-JSON text unchanged. */ }
      if (Array.isArray(value)) return value.map(canonical)
      if (object(value)) return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]))
      return value
    }
    const nested = sources.some((source) => source.mapping?.document || source.mapping?.chunk || source.mapping?.score)
    for (const source of sources) {
      const mapping = source.mapping || {}
      if (!Object.entries(mapping).some(([key, value]) => !['query', 'document', 'chunk', 'score'].includes(key) && (Array.isArray(value) ? value.length : value))) continue
      check(mapping.query, source.name + '：请选择问题关联键')
      for (const [field, path] of Object.entries(mapping)) {
        if (!path || (Array.isArray(path) && !path.length) || ['query', 'document', 'chunk', 'score'].includes(field)) continue
        for (const item of Array.isArray(path) ? path : [path])
          check(source.rows.some((row) => read(row, item) !== undefined), source.name + '：找不到字段 ' + item)
      }
      const seen = new Set()
      source.rows.forEach((row, index) => {
        const where = source.name + ' · 第 ' + (index + 1) + ' 条'
        let key
        try { key = id(read(row, mapping.query)) } catch (error) { throw Error(where + ' · ' + error.message) }
        check(!seen.has(key), where + ' · 问题关联键重复 ' + key)
        seen.add(key)
        const target = combined.get(key) || { id: key, origins: {} }
        const docPaths = Array.isArray(mapping.docs) ? mapping.docs : mapping.docs ? [mapping.docs] : []
        if (usable(target.docs) && docPaths.some((path) => usable(read(row, path))))
          throw Object.assign(Error('问题 ' + key + ' 存在多份检索结果：' + target.origins.docs + '；' + where), {
            question: key,
            conflictingResults: [
              { origin: target.origins.docs, values: [target.docs] },
              { origin: where, values: docPaths.map((path) => read(row, path)).filter(usable) },
            ],
          })
        for (const metadata of ['truncated', 'depth', 'status', 'annotation_scope']) {
          const value = row[metadata]
          if (!usable(value)) continue
          if (usable(target[metadata]))
            check(target[metadata] === value, '问题 ' + key + ' 的 ' + metadata + ' 冲突：' + target.origins[metadata] + '；' + where)
          else {
            target[metadata] = value
            target.origins[metadata] = where
          }
        }
        for (const field of ['text', 'docs', 'scores', 'grades', 'binary', 'labels']) {
          if (!mapping[field] || (Array.isArray(mapping[field]) && !mapping[field].length)) continue
          const paths = Array.isArray(mapping[field]) ? mapping[field] : [mapping[field]]
          const values = paths.map((path) => read(row, path)).filter(usable)
          let value = values[0]
          if (values.length > 1) {
            if (field === 'grades') {
              value = Object.create(null)
              for (const part of values) {
                const grades = decoded(part)
                check(object(grades), where + ' · 等级列须为对象')
                for (const [doc, grade] of Object.entries(grades)) {
                  check(!Object.hasOwn(value, doc) || value[doc] === grade, where + ' · 标注冲突 ' + doc)
                  value[doc] = grade
                }
              }
            } else if (['docs', 'scores', 'binary', 'labels'].includes(field)) {
              value = values.flatMap((part) => {
                const parsed = decoded(part)
                return Array.isArray(parsed) ? parsed : [parsed]
              })
            } else check(false, where + ' · 同一来源的 ' + field + ' 只能选择一个字段')
          }
          if (field === 'docs' && usable(value) && nested) {
            const items = decoded(value)
            const list = Array.isArray(items) ? items : [items]
            value = list.map((item) => {
              if (!object(item)) return { document: item }
              check(mapping.document, where + ' · 对象命中项需要文档 ID 字段')
              const result = { document: read(item, mapping.document) }
              if (mapping.chunk) result.chunk = read(item, mapping.chunk)
              if (mapping.score) result.score = read(item, mapping.score)
              return result
            })
          }
          if (!usable(value)) continue
          if (usable(target[field])) {
            check(field !== 'docs', '问题 ' + key + ' 存在多份检索结果：' + target.origins[field] + '；' + where)
            check(JSON.stringify(canonical(target[field])) === JSON.stringify(canonical(value)), '问题 ' + key + ' 的 ' + field + ' 冲突：' + target.origins[field] + '；' + where)
          } else {
            target[field] = value
            target.origins[field] = where
          }
        }
        combined.set(key, target)
      })
    }
    const records = [...combined.values()]
    check(records.length, '没有参与映射的数据')
    for (const record of records) {
      const origin = Object.values(record.origins)[0] || '未知来源'
      check(usable(record.docs) || usable(record.labels), '问题 ' + record.id + ' 缺少检索结果 · ' + origin)
      check(['grades', 'binary', 'labels'].some((key) => usable(record[key])), '问题 ' + record.id + ' 缺少标注 · ' + origin)
    }
    return records
  }
  function adaptMerged(sources, options = {}, rows = mergeSources(sources)) {
    const groups = new Map()
    const nested = sources.some((source) => source.mapping?.document || source.mapping?.chunk || source.mapping?.score)
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]
      const items = nested && Array.isArray(row.docs) ? row.docs : []
      const signature = JSON.stringify({
        docs: row.docs !== undefined,
        scores: row.scores !== undefined,
        grades: row.grades !== undefined,
        binary: row.binary !== undefined,
        labels: row.labels !== undefined,
        chunk: items.some((item) => item?.chunk !== undefined),
        score: items.some((item) => item?.score !== undefined),
      })
      if (!groups.has(signature)) groups.set(signature, [])
      groups.get(signature).push({ row, index: i })
    }
    const results = new Array(rows.length)
    const parents = new Map()
    for (const [signature, group] of groups) {
      const kind = JSON.parse(signature)
      const mapping = { query: 'id', text: 'text', scope: 'complete', ...options }
      for (const field of ['docs', 'scores', 'grades', 'binary', 'labels']) mapping[field] = kind[field] ? field : ''
      if (nested && kind.docs) mapping.document = 'document'
      if (kind.chunk) mapping.chunk = 'chunk'
      if (kind.score) mapping.score = 'score'
      const adapted = adapt(group.map((entry) => entry.row), mapping, null, 'multi-source')
      for (let j = 0; j < group.length; j++) {
        const value = adapted[j]
        for (const hit of value.record.hits) if (hit.chunk) {
          check(!parents.has(hit.chunk) || parents.get(hit.chunk) === hit.document, '片段父文档冲突 ' + hit.chunk)
          parents.set(hit.chunk, hit.document)
        }
        results[group[j].index] = value
      }
    }
    for (let i = 0; i < results.length; i++) {
      const origins = rows[i].origins
      results[i].record.source.results = origins.docs || origins.labels
      results[i].record.source.annotations = origins.grades || origins.binary || origins.labels
    }
    return results
  }
  // Keep original paths for single-source exports, chat edits and ranked columns.
  function prepareEvaluation(sources, identity, importId) {
    if (sources.length === 1) {
      const { rows: raw, workbookId, mapping: selected } = sources[0]
      const mapping = { scope: 'complete', identity }
      for (const [key, value] of Object.entries(selected)) {
        if (['identity', 'scope', 'annotationId'].includes(key)) continue
        if (Array.isArray(value)) {
          check(!value.some((path) => path.includes(',')), '字段名含逗号，请先修改列名')
          mapping[key] = value.join(',')
        } else mapping[key] = value
      }
      check(mapping.query, '请选择问题关联键')
      check(mapping.docs || mapping.labels, '请选择检索结果或位置等级')
      check(mapping.grades || mapping.binary || mapping.labels, '请选择相关性标注字段')
      if (!mapping.docs) mapping.scores = mapping.document = mapping.chunk = mapping.score = ''
      if (mapping.score) mapping.scores = ''
      return { raw, mapping, workbookId, data: adapt(raw, mapping, null, importId) }
    }
    const raw = mergeSources(sources)
    const mapping = { query: 'id', text: 'text', docs: 'docs', scores: 'scores', grades: 'grades', binary: 'binary', labels: 'labels', scope: 'complete', identity }
    return { raw, mapping, sources, data: adaptMerged(sources, { identity }, raw) }
  }
  return { inspectHits, inferJudgment, prepareEvaluation, parse, fields, itemFields, match, suggest, formats, activeMapping, adapt, project, aliases, read, decoded, mergeSources, adaptMerged }
})()
if (typeof module !== 'undefined') module.exports = Retrieval
