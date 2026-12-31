'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createServer } = require('../server')
const { settings } = require('../model-settings')
const sample = {
  EVALRIFT_BASE_URL: 'https://example.invalid/v1',
  EVALRIFT_MODEL: 'initial',
  EVALRIFT_API_KEY: 'mock-secret',
}
const save = (s, patch = {}) =>
  s.change({
    version: s.status().version,
    action: 'save',
    base: sample.EVALRIFT_BASE_URL,
    name: 'configured',
    key: '',
    keepKey: true,
    persist: false,
    ...patch,
  })

test('model settings preserve credentials only for the same endpoint and never echo them', async () => {
  const s = settings(sample)
  const old = s.status().version
  const first = await save(s)
  assert.equal(s.modelEnv().EVALRIFT_API_KEY, 'mock-secret')
  assert.doesNotMatch(JSON.stringify(first), /mock-secret/)
  await assert.rejects(save(s, { version: old }), /更改/)
  for (const base of [
    'http://example.invalid',
    'https://user:pass@example.invalid',
    'https://example.invalid/?key=x',
    'invalid',
  ]) {
    await assert.rejects(save(s, { base }))
  }
  assert.equal(s.status().version, first.version)
  await save(s, { base: 'http://localhost:8000/v1/chat/completions' })
  assert.equal(s.modelEnv().EVALRIFT_API_KEY, '')
  assert.equal(s.status().base, 'http://localhost:8000/v1')
  await s.change({ action: 'reset', version: s.status().version })
  assert.deepEqual(s.modelEnv(), sample)
})

test('saving locally is explicit, survives restart and can be cleared without touching environment', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evalrift-settings-'))
  const file = path.join(dir, 'settings.json')
  t.after(() => {
    fs.rmSync(file, { force: true })
    fs.rmdirSync(dir)
  })
  const s = settings({}, file)
  await save(s)
  assert.equal(fs.existsSync(file), false)
  await save(s, { persist: true, key: 'temporary-test-key' })
  const restored = settings(sample, file)
  assert.equal(restored.status().saved, true)
  assert.equal(restored.modelEnv().EVALRIFT_API_KEY, 'temporary-test-key')
  await restored.change({ action: 'reset', version: restored.status().version })
  assert.equal(fs.existsSync(file), false)
  assert.deepEqual(restored.modelEnv(), sample)
})

test('same-origin synthetic tool probe, hot application, key redaction and stale request protection', async (t) => {
  async function start(server) {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    return 'http://127.0.0.1:' + server.address().port
  }
  const calls = []
  const base =
    (await start(
      require('node:http').createServer(async (req, res) => {
        let body = ''
        for await (const chunk of req) body += chunk
        calls.push({ url: req.url, auth: req.headers.authorization, body })
        if (req.headers.authorization !== 'Bearer mock-key') return res.writeHead(401).end('private details')
        const args = {
          action: 'map',
          suggestions: [{ key: 'query', field: 0, confidence: 'high', reason: '编号' }],
        }
        res.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  tool_calls: [{ function: { name: 'evaluate_retrieval', arguments: JSON.stringify(args) } }],
                },
              },
            ],
          }),
        )
      }),
    )) + '/v1'
  const origin = await start(createServer({}))
  const status = async () => (await fetch(origin + '/api/status')).json()
  const initial = await status()
  const input = {
    base,
    name: 'test-model',
    key: 'mock-key',
    version: initial.version,
    persist: false,
    action: 'test',
  }
  const post = (url, data, extra = {}) =>
    fetch(origin + url, {
      method: 'POST',
      headers: { origin, 'content-type': 'application/json', ...extra },
      body: JSON.stringify(data),
    })
  const apply = (patch = {}, headers) => post('/api/model-settings', { ...input, ...patch }, headers)
  assert.equal((await apply({}, { origin: 'https://example.invalid' })).status, 403)
  assert.equal(calls.length, 0)
  assert.equal((await fetch(origin + '/.local/model-settings.json')).status, 404)
  const failure = await apply({ key: 'wrong' })
  assert.equal(failure.status, 422)
  assert.doesNotMatch(await failure.text(), /private details|wrong/)
  assert.deepEqual(await (await apply({ raw: 'private-data' })).json(), { ok: true })
  assert.doesNotMatch(calls[1].body, /private-data|mock-key/)
  assert.deepEqual(await status(), initial)
  const saved = await (await apply({ action: 'save' })).json()
  assert.equal(saved.model, true)
  assert.doesNotMatch(JSON.stringify(saved), /mock-key/)
  const payload = require('./mapping-agent').payload(require('./mapping-agent').profile([{ id: 'x' }]))
  assert.equal((await post('/api/agent', payload, { 'x-model-version': initial.version })).status, 409)
  assert.equal((await post('/api/agent', payload, { 'x-model-version': saved.version })).status, 200)
  assert.equal(calls.length, 3)
  assert.equal(calls[2].url, '/v1/chat/completions')
  assert.equal(calls[2].auth, 'Bearer mock-key')
})
