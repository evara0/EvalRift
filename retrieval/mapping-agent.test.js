'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const agent = require('./mapping-agent')
const memory = require('./mapping-memory')
const { plan } = require('../server')
const raw = [
  {
    request_no: 'private-query',
    input_content: 'private-question',
    search_results: [{ id: 'private-chunk', parent_id: 'private-doc', similarity: 0.83 }],
  },
]
const gold = [{ qid: 'private-query', judgments: { 'private-doc': 1 } }]
const profile = agent.profile(raw, gold)
const env = { EVALRIFT_MODEL: 'mock', EVALRIFT_BASE_URL: 'http://localhost:1234/v1' }
const input = agent.payload(profile)
const suggestion = { key: 'query', field: 0, confidence: 'high', reason: '编号' }
test('origin compares field IDs with rules and attributes overrides to memory', () => {
  const p = agent.profile([
    {
      request_no: 'q1',
      customer_input: 'question',
      search_results: [{ parent_id: 'a', source_doc: 'b' }],
    },
  ])
  const remote = [
    suggestion,
    { ...suggestion, key: 'text', field: p.find('text', 'customer_input') },
    { ...suggestion, key: 'document', field: p.find('document', 'source_doc', p.rules.docs) },
  ]
  const picks = agent.recommend(p, remote)
  assert.deepEqual(
    picks.map((s) => [s.key, s.origin]),
    [
      ['query', 'agreement'],
      ['text', 'supplement'],
      ['docs', 'rule'],
      ['document', 'difference'],
    ],
  )
  const doc = picks.find((s) => s.key === 'document')
  assert.equal(doc.rulePath, 'search_results[].parent_id')
  assert.equal(doc.modelPath, 'search_results[].source_doc')
  for (const omit of [false, true]) {
    const history = [{ ...suggestion, count: 1, trusted: true, omit }]
    const query = agent.recommend(p, remote, history).find((s) => s.key === 'query')
    assert.equal(query.origin, 'memory')
  }
  assert.ok(agent.recommend(p).every((s) => s.origin === 'rule'))
})
test('unique question text is a fallback key when no ID is available', () => {
  const picks = (rows) => agent.recommend(agent.profile(rows))
  const result = picks([{ question: '问题甲' }, { question: '问题乙' }])
  assert.equal(result.find((s) => s.key === 'query').path, 'question')
  assert.ok(!result.some((s) => s.key === 'text'))
  assert.ok(!picks([{ question: '重复' }, { question: '重复' }]).some((s) => s.key === 'query'))
  assert.equal(picks([{ id: '01', question: '问题甲' }]).find((s) => s.key === 'query').path, 'id')
})

test('question text containing a JSON array stays private', () => {
  const p = agent.profile([{ id: 'q1', question: '[{"private-chunk":"private-data"}]' }])
  assert.doesNotMatch(JSON.stringify(agent.payload(p)), /private-/)
})
const respond = (args) => async () => ({
  ok: true,
  json: async () => ({
    choices: [
      {
        message: {
          tool_calls: [{ function: { name: 'evaluate_retrieval', arguments: JSON.stringify(args) } }],
        },
      },
    ],
  }),
})
test('nested fields, separate gold and ambiguous chunk', () => {
  const picks = agent.recommend(profile)
  assert.deepEqual(
    picks.map((x) => x.path),
    ['request_no', 'input_content', 'search_results', 'parent_id', 'id', 'similarity', 'judgments', 'qid'],
  )
  assert.deepEqual(
    picks.filter((x) => x.warning).map((x) => x.key),
    ['chunk'],
  )
  assert.ok(!agent.recommend(profile, [{ ...suggestion, key: 'score' }]).some((x) => x.key === 'score'))
})
test('local validation detects mismatched joins, labels, grades and parent conflicts', () => {
  const warnings = (r, g) =>
    agent
      .recommend(agent.profile(r, g))
      .filter((x) => x.warning)
      .map((x) => x.key)
  assert.ok(warnings(raw, [{ ...gold[0], qid: 'other' }]).includes('annotationId'))
  assert.ok(warnings([{ id: 'a', docs: ['a'], labels: [1, 2] }]).includes('labels'))
  assert.ok(warnings([{ id: 'a', docs: ['a'], qrels: { a: -1 } }]).includes('grades'))
  assert.ok(
    warnings([
      {
        id: 'a',
        hits: [
          { chunk_id: 'x', doc_id: 'a' },
          { chunk_id: 'x', doc_id: 'b' },
        ],
      },
    ]).includes('document'),
  )
})
test('only descriptors and bounded references reach the single mapping tool', async () => {
  const response = { action: 'map', suggestions: [suggestion] }
  const result = await plan(input, env, async (url, options) => {
    const body = JSON.parse(options.body)
    assert.equal(body.tools.length, 1)
    assert.equal(body.tools[0].function.name, 'evaluate_retrieval')
    assert.doesNotMatch(options.body, /private-|0\.83/)
    return respond(response)()
  })
  assert.deepEqual(result, response)
  await assert.rejects(plan({ ...input, raw }, env, respond(response)))
  for (const args of [
    { action: 'evaluate' },
    { ...response, scope: 'complete' },
    { ...response, suggestions: [suggestion, suggestion] },
    { ...response, suggestions: [{ ...suggestion, field: 90 }] },
  ])
    await assert.rejects(plan(input, env, respond(args)))
  await assert.rejects(
    plan(input, env, async () => {
      throw Error('timeout')
    }),
    /timeout/,
  )
})

test('nested paths are usable without disclosing dynamic grade keys', () => {
  const p = agent.profile([
    {
      request: { id: 'Q1' },
      data: { records: [{ segment: { document_id: 'D1', id: 'C1' } }] },
      other: { 'private-doc': 2 },
    },
  ])
  assert.deepEqual(
    agent.recommend(p).map((s) => s.path),
    ['request.id', 'data.records', 'segment.document_id', 'segment.id'],
  )
  assert.doesNotMatch(JSON.stringify(agent.payload(p)), /private-doc/)
})
test('only a manual difference with a valid path is recorded, once per import', () => {
  const p = agent.profile([{ id: 'Q1', docs: ['a'], qrels: { a: 1 }, custom: 'Q2', other: 'Q3' }])
  const state = { enabled: true, records: [] }
  const edits = (query, keys = ['query']) =>
    memory.corrections(p, agent.recommend(p), new Set(keys), { query }, 'A')
  for (const changes of [edits('id'), edits('invalid'), edits('custom', [])]) assert.equal(changes.length, 0)
  for (const id of ['one', 'one', 'two']) memory.merge(state, edits('custom'), id)
  assert.equal(state.records[0].count, 2)
  assert.doesNotMatch(JSON.stringify(state), /Q1|Q2|Q3/)
  const match = memory.recall(state, p, 'A')
  const pick = agent.recommend(p, [], match)[0]
  assert.equal(pick.source, '记忆')
  assert.equal(pick.path, 'custom')
  assert.equal(pick.warning, '')
  assert.deepEqual(memory.recall(state, p, 'B'), [])
  assert.deepEqual(memory.recall(state, p, ''), [])
  assert.deepEqual(memory.recall({ ...state, enabled: false }, p, 'A'), [])
  const similar = agent.profile([
    { id: 'Q2', docs: ['b'], qrels: { b: 1 }, custom: 'Q4', other: 'Q3', more: 'x' },
  ])
  assert.equal(memory.recall(state, similar, 'A')[0].trusted, false)
  memory.merge(state, edits('other'), 'three')
  const conflicts = memory.recall(state, p, 'A')
  assert.match(agent.recommend(p, [], conflicts)[0].warning, /冲突/)
  state.records[0].enabled = false
  assert.equal(memory.recall(state, p, 'A').length, 1)
})
test('unknown sources require confirmation, separate file mode and missing fields are isolated', () => {
  const p = agent.profile([{ id: 'Q1', alt: 'Q2' }])
  const state = { enabled: true, records: [] }
  const c = memory.corrections(p, agent.recommend(p), new Set(['query']), { query: 'alt' }, '')
  memory.merge(state, c, 'a')
  const matches = memory.recall(state, p, '')
  assert.ok(agent.recommend(p, [], matches)[0].warning)
  assert.equal(memory.recall(state, agent.profile([{ id: 'Q1' }]), '').length, 0)
  assert.equal(memory.recall(state, agent.profile([{ id: 'Q1', alt: 'Q2' }], gold), '').length, 0)
  assert.equal(agent.payload(p, Array(10).fill(matches[0])).memories.length, 8)
})
test('cleared optional fields require confirmation and enter model context as omissions', async () => {
  const p = agent.profile([{ id: 'q1', question: 'private', docs: ['a'], qrels: { a: 1 } }])
  const changes = memory.corrections(p, agent.recommend(p), new Set(['text']), { text: '' }, 'A')
  const state = { enabled: true, records: [] }
  memory.merge(state, changes, 'one')
  const history = memory.recall(state, p, 'A')
  const text = agent.recommend(p, [], history).find((s) => s.key === 'text')
  assert.equal(text.path, '')
  assert.ok(text.warning)
  await plan(agent.payload(p, history), env, async (url, options) => {
    const message = JSON.parse(JSON.parse(options.body).messages[1].content)
    assert.equal(message.memories[0].omit, true)
    assert.doesNotMatch(options.body, /private/)
    return respond({ action: 'map', suggestions: [] })()
  })
})
test('both sample imports evaluate using the corrected parent document field', () => {
  const adapter = require('./adapter')
  const tool = require('./tool')
  for (const name of ['first', 'next']) {
    const rows = adapter.parse(
      require('node:fs').readFileSync(require.resolve('../examples/mapping-' + name + '.jsonl'), 'utf8'),
    )
    const picks = agent.recommend(agent.profile(rows))
    const mapping = Object.fromEntries(picks.filter((s) => !s.warning).map((s) => [s.key, s.path]))
    assert.equal(mapping.document, 'parent_id')
    const data = adapter.adapt(rows, { ...mapping, scope: 'complete', document: 'source_doc' })
    assert.equal(tool.run({ action: 'evaluate' }, { data, k: 3, filter: 'all' }).summary.recall.value, 1)
  }
})
