'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const { open } = require('./files')
const { adapt, suggest, itemFields, formats, activeMapping } = require('./adapter')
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
