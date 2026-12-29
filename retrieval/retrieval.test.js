'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fixtures = require('../contracts/retrieval/examples.json')
const { parse, suggest, adapt } = require('./adapter')
const tool = require('./tool')
const { createServer, plan } = require('../server')

function convert(rows, overrides = {}, annotations) {
  const mapping = { ...suggest(rows, annotations), scope: 'complete', ...overrides }
  return adapt(rows, mapping, annotations)
}
const row = { id: '001', docs: ['A', 'B', 'C'], qrels: { A: 1, B: 0, D: 3 } }
const run = (data, k = 3) => tool.run({ action: 'evaluate', k }, { data, filter: 'all' })

test('two independent sources yield identical document metrics and preserve original hits', () => {
  const [flat, nested] = fixtures.cases.map((c) =>
    convert(
      [c.raw],
      { identity: c.identity, kind: c.template.kind },
      c.annotation ? [c.annotation] : undefined,
    ),
  )
  assert.deepEqual(run(flat).summary, run(nested).summary)
  assert.deepEqual(nested[0].ranks, [[1, 2], [3], [4]])
  assert.deepEqual(nested[0].record.hits, fixtures.cases[1].normalized.hits)
  assert.equal(run(nested).rows[0].ap, (1 + 2 / 3) / 2)
  assert.equal(run(nested, 2).rows[0].recall, 0.5)
})
test('mixed old JSONL, array and CSV, leading zeros and ordered columns', () => {
  const mixed = [row, { id: '002', relevance_labels: [1, 0] }]
  const data = convert(parse(mixed.map((r) => JSON.stringify(r)).join('\n')))
  assert.equal(run(data).summary.recall.n, 1)
  assert.deepEqual(parse(JSON.stringify(mixed)), mixed)
  const csv = 'id,question,a,b,ref,ref2\r\n001,"test,\n""yes""",01,1,"[""1""]","[""1""]"'
  const [r] = convert(parse(csv, 'sample.csv'), { docs: 'a,b', binary: 'ref,ref2' })
  assert.equal(r.question, 'test,\n"yes"')
  assert.deepEqual(r.docs, ['01', '1'])
  assert.deepEqual(r.labels, [0, 1])
  assert.throws(() => parse('x,x\n1,2', 'test.csv'), /重复/)
})
test('incomplete scope, misaligned arrays, malformed or conflicting grades never count', () => {
  for (const scope of ['unknown', 'partial', 'returned'])
    assert.throws(() => convert([row], { scope }), /全部候选/)
  assert.throws(() => convert([{ ...row, annotation_scope: '部分候选池' }]), /冲突/)
  assert.throws(() => convert([row], { grades: '', binary: 'qrels' }), /二元/)
  assert.throws(() => convert([{ ...row, also: { A: 3 } }], { grades: 'qrels,also' }), /冲突/)
  assert.throws(() => convert([{ ...row, qrels: { A: true } }]), /标注须为 0 到 100 的整数/)
  assert.throws(() => convert([{ ...row, scores: [0.4] }]), /分数数量/)
  assert.throws(() => convert([{ id: 'x', docs: ['A'], labels: [3, 2] }]), /数量/)
  assert.throws(() => convert([{ id: 'x', labels: '3||2' }]), /空位/)
  assert.throws(() => convert([{ id: 'x', labels: [1] }], { docs: 'misspelled' }), /找不到列/)
  assert.throws(() => convert([{ ...row, docs: ['A', 'A'] }]), /重复/)
  assert.deepEqual(convert([row])[0].labels, [1, 0, 0])
})
test('identity and pairing checks', () => {
  const input = [
    { id: '1', docs: ['X'] },
    { id: '2', docs: ['B'] },
  ]
  const gold = [
    { id: '2', qrels: { B: 1 } },
    { id: '1', qrels: { A: 1 } },
  ]
  const m = { identity: { documents: { X: 'A', B: 'B' } } }
  assert.equal(run(convert(input, m, gold)).summary.recall.value, 1)
  assert.throws(() => convert(input, { identity: { documents: { X: 'A' } } }, gold), /身份/)
  assert.throws(() => convert(input, m, [gold[1]]), /未配对/)
  assert.throws(() => convert(input, m, [...gold, gold[0]]), /重复/)
  assert.throws(() => convert([row, row]), /重复/)
  assert.throws(
    () =>
      convert(
        [
          {
            ...row,
            hits: [
              { document_id: 'A', chunk_id: 's' },
              { document_id: 'B', chunk_id: 's' },
            ],
          },
        ],
        { docs: 'hits', document: 'document_id', chunk: 'chunk_id' },
      ),
    /父文档冲突/,
  )
})
test('short list, empty, local judgments and failed runs have distinct behavior', () => {
  const out = run(convert([{ ...row, docs: [] }])).rows[0]
  assert.equal(out.recall, 0)
  assert.equal(out.ap, 0)
  assert.equal(out.ndcg, null)
  const local = run(convert([{ id: 'q', labels: '1|0|1' }])).rows[0]
  for (const field of ['ndcg', 'recall', 'ap', 'missing']) assert.equal(local[field], null)
  assert.throws(() => convert([{ ...row, status: 'timeout' }]), /执行失败/)
  assert.throws(() => convert([{ ...row, truncated: true }]), /截断/)
})
test('single tool only drafts aliases and mappings, supports filtering and selection', () => {
  const ctx = { raw: [row], mapping: suggest([row]), k: 3, data: convert([row]), filter: 'all' }
  const result = tool.run(tool.local('把 A 映射为 X'), ctx)
  assert.equal(result.draft.identity.documents.A, 'X')
  assert.equal(ctx.mapping.identity, undefined)
  assert.equal(tool.run(tool.local('docs=results'), ctx).draft.docs, 'results')
  assert.equal(tool.run(tool.local('Top 5 未命中'), ctx).visible.length, 0)
  assert.equal(tool.run(tool.local('查看 #001'), ctx).selected, '001')
  assert.throws(() => tool.run(tool.local('Top 0'), ctx))
  assert.throws(() => tool.checked('evaluate_retrieval', { action: 'map', mapping: { scope: 'complete' } }))
  assert.throws(() => tool.checked('evaluate_retrieval', { action: 'map', filter: 'all' }))
})
const env = { EVALRIFT_MODEL: 'mock', EVALRIFT_BASE_URL: 'http://127.0.0.1:9999/v1' }
const input = { message: '切换至 Top 5', fields: ['a', 'b'], k: 3, raw: 'never send' }
const response = (name, args) => ({
  ok: true,
  json: async () => ({
    choices: [{ message: { tool_calls: [{ function: { name, arguments: JSON.stringify(args) } }] } }],
  }),
})
test('model sees exactly one tool and no extra input. Invalid calls rejected', async () => {
  const args = await plan(input, env, async (url, options) => {
    const payload = JSON.parse(options.body)
    assert.equal(payload.tools.length, 1)
    assert.equal(payload.tools[0].function.name, 'evaluate_retrieval')
    assert.ok(!options.body.includes(input.raw))
    return response('evaluate_retrieval', { action: 'evaluate', k: 5 })
  })
  assert.equal(args.k, 5)
  await assert.rejects(
    plan(input, env, async () => response('other', {})),
    /仅允许/,
  )
  await assert.rejects(
    plan(input, env, async () => response('evaluate_retrieval', { action: 'evaluate', k: 0 })),
    /无效/,
  )
})
test('loopback model integration and local service boundaries', async (t) => {
  const mock = require('node:http').createServer((req, res) => {
    assert.equal(req.url, '/v1/chat/completions')
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              tool_calls: [
                {
                  function: {
                    name: 'evaluate_retrieval',
                    arguments: JSON.stringify({ action: 'map', mapping: { docs: 'a' } }),
                  },
                },
              ],
            },
          },
        ],
      }),
    )
  })
  const start = async (s) => {
    s.listen(0, '127.0.0.1')
    await once(s, 'listening')
    t.after(() => s.close())
    return 'http://127.0.0.1:' + s.address().port
  }
  const origin = await start(createServer({ ...env, EVALRIFT_BASE_URL: (await start(mock)) + '/v1' }))
  const headers = { 'Content-Type': 'application/json', origin }
  const request = { method: 'POST', headers, body: JSON.stringify(input) }
  const mapped = await (await fetch(origin + '/api/agent', request)).json()
  assert.equal(tool.run(mapped, { raw: [row] }).draft.docs, 'a')
  assert.equal((await fetch(origin + '/server.js')).status, 404)
  headers.origin = 'https://unrelated.invalid'
  assert.equal((await fetch(origin + '/api/agent', request)).status, 403)
})
