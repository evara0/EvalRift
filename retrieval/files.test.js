'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { open, openAll, bindDrop } = require('./files')
const { inspectHits, inferJudgment, prepareEvaluation, adapt, adaptMerged, suggest, itemFields, formats, activeMapping, mergeSources } = require('./adapter')
const tool = require('./tool')

const load = (name) =>
  open(new File([readFileSync(join(__dirname, '../contracts/retrieval/files', name))], name))
function evaluate(rows, gold) {
  const data = adapt(rows, { ...suggest(rows, gold), scope: 'complete' }, gold)
  return tool.run({ action: 'evaluate', k: 3 }, { data, filter: 'all' })
}

test('formats infer list, columns, nested hits, mixed and position-only inputs', () => {
  assert.deepEqual(formats({ docs: 'docs', grades: 'qrels' }, false), { result: 'list', judgment: 'grades' })
  assert.deepEqual(formats({ docs: 'first,second', binary: 'truth' }, false), {
    result: 'columns',
    judgment: 'binary',
  })
  assert.deepEqual(formats({ docs: 'hits', grades: 'qrels', labels: 'labels' }, true), {
    result: 'items',
    judgment: 'mixed',
  })
  assert.deepEqual(formats({ labels: 'labels' }, false), { result: 'positions', judgment: 'labels' })
})
test('changing formats excludes hidden fields from evaluation', () => {
  const rows = [{ id: '01', a: 'D1', b: 'D2', qrels: { D2: 1 }, labels: [1, 0] }]
  const stale = {
    ...suggest(rows),
    docs: 'a,b',
    chunk: 'old',
    document: 'doc',
    score: 's',
    scope: 'complete',
  }
  const columns = activeMapping(stale, 'columns', 'grades')
  assert.deepEqual(adapt(rows, columns)[0].labels, [0, 1])
  assert.deepEqual(adapt(rows, activeMapping(stale, 'list', 'grades'))[0].docs, ['D1'])
  const position = activeMapping(stale, 'positions', 'labels')
  assert.deepEqual(adapt(rows, position)[0].labels, [1, 0])
  assert.equal(position.grades, '')
  assert.equal(position.docs, '')
})

test('mapping aliases use priority, source and full paths including later rows', () => {
  const rows = Array.from({ length: 31 }, () => ({ id: '1', case_id: '2', query_text: 'q' }))
  rows.push({ QUERY_ID: '3', data: { records: '[{"segment":{"document_id":"d","id":"c"}}]' } })
  const suggested = suggest(rows, [{ case_id: '3', question: 'q', qrels: { d: 1 } }])
  assert.equal(suggested.query, 'QUERY_ID')
  assert.equal(suggested.annotationId, 'case_id')
  assert.equal(suggested.text, 'question')
  assert.equal(suggested.docs, 'data.records')
  assert.equal(suggested.document, 'segment.document_id')
  assert.equal(suggested.chunk, 'segment.id')
  assert.equal(suggested.binary, '')
  assert.equal(suggest(rows).text, '')
  assert.deepEqual(itemFields(rows, 'id'), [])
})

test('Excel and Snappy Parquet match the JSONL contract, including grade zero and ranks', async () => {
  const sample = await load('../projected.jsonl')
  const expected = evaluate(sample.rows)
  for (const file of ['single.xls', 'single.xlsx', 'queries.parquet']) {
    const source = await load(file)
    const result = evaluate(source.rows.slice(0, 1))
    assert.deepEqual(result.summary, expected.summary)
    assert.deepEqual(result.rows[0], expected.rows[0])
    if (file.startsWith('single')) assert.equal(source.name, file + ' · 单表')
  }
})
test('explicit sheet roles, skipped blanks, padded numeric ID and reversed judgments', async () => {
  const book = await load('paired.xlsx')
  assert.deepEqual(book.sheets, ['说明', '检索结果', '标注'])
  assert.throws(() => book.select('说明'), /说明.*表头/)
  assert.throws(() => book.select(''), /请选择/)
  const result = book.select('检索结果')
  const gold = book.select('标注')
  assert.equal(result.name, 'paired.xlsx · 检索结果')
  assert.equal(gold.name, 'paired.xlsx · 标注')
  assert.deepEqual(
    result.rows.map((r) => r.id),
    ['012', '018'],
  )
  assert.deepEqual(
    gold.rows.map((r) => r.id),
    ['018', '012'],
  )
  assert.throws(() => adapt(result.rows, suggest(result.rows, gold.rows), gold.rows), /确认标注/)
  assert.throws(() => evaluate(result.rows, gold.rows.slice(1)), /未配对/)
  const together = evaluate(result.rows, gold.rows)
  assert.deepEqual(
    together.rows.map((r) => r.labels),
    [
      [1, 0, 2],
      [0, 1],
    ],
  )
  assert.deepEqual(together.summary, evaluate((await load('queries.parquet')).rows).summary)
  assert.deepEqual(together.rows, evaluate(result.rows, (await load('gold.parquet')).rows).rows)
})
test('Zstd Parquet nested hits preserve large integer IDs, positions and zero score', async () => {
  const { rows } = await load('nested.parquet')
  assert.equal(rows[0].query_id, '9223372036854775803')
  assert.equal(rows[0].hits[0].score, 0)
  const [result] = adapt(rows, suggest(rows))
  assert.deepEqual(result.docs, ['D2', 'D1'])
  assert.deepEqual(result.labels, [0, 1])
})
test('invalid files and oversized inputs fail before mapping, original CSV remains supported', async () => {
  for (const name of ['bad.xlsx', 'bad.xls', 'bad.parquet'])
    await assert.rejects(open(new File(['id,docs\n01,D1'], name)), /Excel|parquet/i)
  await assert.rejects(open({ size: 5 * 1024 * 1024 + 1 }), /5 MiB/)
  const csv = await open(new File(['id,docs\n01,D1'], 'original.CSV'))
  assert.deepEqual(csv.rows, [{ id: '01', docs: 'D1' }])
})

test('multi-file import skips invalid sheets and files without losing later sources', async () => {
  const fixture = (name) => new File([readFileSync(join(__dirname, '../contracts/retrieval/files', name))], name)
  const csv = new File(['id,docs\n01,D1'], 'a.csv')
  const { sources, skipped } = await openAll([
    new File(['bad'], 'broken.xlsx'), fixture('paired.xlsx'), new File(['{'], 'broken.json'),
    csv, fixture('empty-sheet.xlsx'), fixture('single.xlsx'),
  ])
  assert.deepEqual(sources.map((s) => s.name), [
    'paired.xlsx · 检索结果', 'paired.xlsx · 标注', 'a.csv', 'empty-sheet.xlsx · 数据', 'single.xlsx · 单表',
  ])
  assert.equal(skipped.length, 4)
  assert.match(skipped[0], /broken.xlsx.*格式/)
  assert.match(skipped[1], /paired.xlsx.*说明.*表头/)
  assert.match(skipped[2], /broken.json/)
  assert.match(skipped[3], /empty-sheet.xlsx.*为空/)
  assert.deepEqual(sources[0].rows.map((row) => row.id), ['012', '018'])
})

test('batch reports every failure, including size and extension, and supports a clean retry', async () => {
  const files = [new File(['bad'], 'bad.exe'), new File([new Uint8Array(5242881)], 'large.csv')]
  const { sources, skipped } = await openAll(files, ['.csv'])
  assert.deepEqual(sources, [])
  assert.match(skipped[0], /bad.exe.*格式/)
  assert.match(skipped[1], /large.csv.*5 MiB/)
  const retry = await openAll([...files, new File(['id,docs\n01,D1'], 'ok.CSV')], ['.csv'])
  assert.equal(retry.sources.length, 1)
  assert.deepEqual(retry.skipped, skipped)
})

test('nested detection separates plain lists, recognized paths and ambiguous document IDs', () => {
  const inspect = (...docs) => inspectHits(docs.map((hits) => ({ hits })), ['hits'])
  assert.equal(inspect(['D1', 'D2'], []), null)
  const known = inspect('[{"segment":{"document_id":"d","id":"c"},"score":0.8}]')
  assert.equal(known.document, 'segment.document_id')
  assert.equal(known.chunk, 'segment.id')
  assert.equal(known.score, 'score')
  assert.equal(known.ambiguous, false)
  assert.equal(inspect([{ document_id: 'd', part: 'a' }, { document_id: 'd', part: 'b' }]).repeated, true)
  assert.equal(inspect([{ document_id: 'd' }], [{ document_id: 'd' }]).ambiguous, false)
  assert.equal(inspect([{ document_id: 'd', score: 'n/a' }]).ambiguous, true)
  const ambiguous = inspect([{ parent_id: 'D1', source_doc: 'D2', id: 'chunk' }])
  assert.equal(ambiguous.ambiguous, true)
  assert.equal(ambiguous.document, '')
  const unknown = inspect([{ ref: 'a', id: '1' }], [{ ref: 'b' }])
  assert.deepEqual(unknown.candidates, ['ref'])
  assert.equal(unknown.ambiguous, true)
})

test('judgment inference separates document grades and IDs, leaving numeric arrays undecided', () => {
  const infer = (...values) => inferJudgment(values.map((gold) => ({ gold })), 'gold')
  assert.equal(infer(null, '{"D1":2}'), 'grades')
  assert.equal(infer([], '["D1","D2"]'), 'binary')
  assert.equal(infer('1,0,2'), 'labels')
  assert.equal(infer([0, 1, 2]), '')
  assert.equal(infer('["012","018"]'), '')
  assert.equal(infer({ D1: 2 }, ['D2']), '')
  assert.equal(infer([]), '')
})

test('shared mapping preserves ranked paths and validates annotations for a single source', () => {
  const rows = [{ id: '01', first: 'D1', second: 'D2', grades: { D1: 1 } }]
  const mapping = { query: 'id', docs: ['second', 'first'], grades: ['grades'] }
  const source = { rows, mapping, workbookId: 'one' }
  const result = prepareEvaluation([source], undefined, 'batch')
  assert.equal(result.raw, rows)
  assert.equal(result.workbookId, 'one')
  assert.equal(result.mapping.docs, 'second,first')
  assert.deepEqual(result.data[0].docs, ['D2', 'D1'])
  assert.deepEqual(result.data[0].labels, [0, 1])
  assert.deepEqual(mapping.docs, ['second', 'first'])
  assert.throws(() => prepareEvaluation([{ ...source, rows: [{ ...rows[0], annotation_scope: 'partial' }] }]), /标注范围/)
  assert.throws(() => prepareEvaluation([{ ...source, mapping: { ...mapping, grades: [] } }]), /标注字段/)
})

test('shared mapping handles single-source nested hits and position-only judgments', () => {
  const rows = [{ id: '1', hits: [{ doc_id: 'A', score: 1 }], relevant_doc_ids: ['A'] }]
  const nested = prepareEvaluation([{ rows, mapping: suggest(rows) }])
  assert.deepEqual(nested.data[0].docs, ['A'])
  const positions = prepareEvaluation([{
    rows: [{ id: '02', labels: [1, 0] }],
    mapping: { query: 'id', docs: [], labels: ['labels'], document: 'old' },
  }])
  assert.deepEqual(positions.data[0].labels, [1, 0])
  assert.equal(positions.mapping.document, '')
})

test('file drop accepts a batch and prevents browser navigation', () => {
  const area = {}
  const classes = new Set()
  const zone = { classList: { add: (value) => classes.add(value), remove: (value) => classes.delete(value) } }
  const files = [new File(['a'], 'a.csv'), new File(['b'], 'b.csv')]
  let received, prevented = 0, stopped = 0
  bindDrop(area, zone, (value) => { received = value })
  const event = { dataTransfer: { types: ['Files'], files }, preventDefault: () => prevented++, stopPropagation: () => stopped++ }
  area.ondragover(event)
  assert.ok(classes.has('dragging'))
  area.ondrop(event)
  assert.deepEqual(received, files)
  assert.equal(prevented, 2)
  assert.equal(stopped, 1)
  assert.equal(classes.has('dragging'), false)
})

test('source merge joins annotations by ID and rejects duplicate retrievals', () => {
  const results = [
    { name: 'a.csv', rows: [{ id: '01', docs: ['D1'] }], mapping: { query: 'id', docs: 'docs' } },
    { name: 'b.csv', rows: [{ key: '02', hits: ['D2'] }], mapping: { query: 'key', docs: 'hits' } },
  ]
  const annotations = { name: 'gold', rows: [{ id: '02', relevant: ['D2'] }, { id: '01', relevant: ['D1'] }], mapping: { query: 'id', binary: 'relevant' } }
  const merged = mergeSources([...results, annotations])
  assert.deepEqual(merged.map((r) => [r.id, r.docs, r.binary]), [
    ['01', ['D1'], ['D1']], ['02', ['D2'], ['D2']],
  ])
  const projected = adaptMerged([...results, annotations])
  assert.equal(projected[0].record.source.results, 'a.csv · 第 1 条')
  assert.equal(projected[0].record.source.annotations, 'gold · 第 2 条')
  const aliased = adaptMerged([
    { name: 'results', rows: [{ id: 'q', docs: ['external'] }], mapping: { query: 'id', docs: 'docs' } },
    { name: 'gold', rows: [{ id: 'q', labels: ['canonical'] }], mapping: { query: 'id', binary: 'labels' } },
  ], { identity: { documents: { external: 'canonical' } } })
  assert.deepEqual(aliased[0].docs, ['canonical'])
  assert.deepEqual(aliased[0].labels, [1])
  assert.throws(() => mergeSources([results[0], { ...results[0], name: 'duplicate.csv' }]), /01.*a\.csv.*duplicate\.csv/)
  assert.throws(() => mergeSources([
    { ...results[0], rows: [{ ...results[0].rows[0], text: 'first' }], mapping: { ...results[0].mapping, text: 'text' } },
    { ...results[0], name: 'other.csv', rows: [{ ...results[0].rows[0], text: 'different' }], mapping: { ...results[0].mapping, text: 'text' } },
  ]), (error) => {
    assert.match(error.message, /存在多份检索结果/)
    assert.equal(error.question, '01')
    assert.deepEqual(error.conflictingResults, [
      { origin: 'a.csv · 第 1 条', values: [['D1']] },
      { origin: 'other.csv · 第 1 条', values: [['D1']] },
    ])
    return true
  })
  assert.throws(() => mergeSources(results), /01.*缺少标注.*a\.csv/)
  assert.throws(() => mergeSources([{ ...results[0], mapping: { query: 'id', docs: 'missing' } }]), /a\.csv.*missing/)
  assert.equal(merged[0].origins.docs, 'a.csv · 第 1 条')
  assert.equal(merged[0].origins.binary, 'gold · 第 2 条')
  const evaluated = adapt(merged, { query: 'id', docs: 'docs', binary: 'binary', scope: 'complete' })
  assert.deepEqual(evaluated.map((record) => record.labels), [[1], [1]])
  assert.throws(() => mergeSources([{ ...results[0], rows: [results[0].rows[0], results[0].rows[0]] }, annotations]), /a\.csv.*问题关联键重复/)
  assert.throws(() => mergeSources([{ name: 'no-id', rows: [{ docs: ['D1'] }], mapping: { docs: 'docs' } }]), /no-id.*问题关联键/)
  const columns = mergeSources([{ name: 'columns.csv', rows: [{ id: 'q', first: 'D1', second: 'D2', relevant: ['D2'] }], mapping: { query: 'id', docs: ['first', 'second'], binary: 'relevant' } }])
  assert.deepEqual(adapt(columns, { query: 'id', docs: 'docs', binary: 'binary', scope: 'complete' })[0].labels, [0, 1])
  const nested = adaptMerged([
    { name: 'hits.json', rows: [{ id: 'q', hits: [{ doc: 'D2' }, { doc: 'D1' }] }], mapping: { query: 'id', docs: 'hits', document: 'doc' } },
    { name: 'gold.csv', rows: [{ qid: 'q', relevant: ['D1'] }], mapping: { query: 'qid', binary: 'relevant' } },
  ])
  assert.deepEqual(nested[0].docs, ['D2', 'D1'])
  assert.deepEqual(nested[0].labels, [0, 1])
  const mixed = adaptMerged([
    { name: 'chunks', rows: [{ id: '01', hits: [{ doc: 'D1', chunk: 'C1' }], gold: { D1: 1 } }], mapping: { query: 'id', docs: 'hits', document: 'doc', chunk: 'chunk', grades: 'gold' } },
    { name: 'documents', rows: [{ id: '02', docs: ['D2'], gold: { D2: 1 } }], mapping: { query: 'id', docs: 'docs', grades: 'gold' } },
  ])
  assert.deepEqual(mixed.map((row) => row.docs), [['D1'], ['D2']])
  assert.equal(mixed[0].record.run.unit, 'chunk')
  assert.equal(mixed[1].record.run.unit, 'document')
  assert.throws(() => adaptMerged([
    { name: 'one', rows: [{ id: '01', hits: [{ doc: 'D1', chunk: 'C1' }], gold: { D1: 1 } }], mapping: { query: 'id', docs: 'hits', document: 'doc', chunk: 'chunk', grades: 'gold' } },
    { name: 'two', rows: [{ id: '02', hits: [{ doc: 'D2', chunk: 'C1', score: 0.5 }], gold: { D2: 1 } }], mapping: { query: 'id', docs: 'hits', document: 'doc', chunk: 'chunk', score: 'score', grades: 'gold' } },
  ]), /片段父文档冲突/)
  const partial = { ...annotations, rows: annotations.rows.map((row) => ({ ...row, annotation_scope: 'partial' })) }
  assert.throws(() => adaptMerged([...results, partial]), /标注范围/)
})
