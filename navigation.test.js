'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const { createServer } = require('./server')
const pages = require('./navigation')

test('navigation entries point to public pages with real anchors and assets', async (t) => {
  const server = createServer({})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const get = (path) => fetch('http://127.0.0.1:' + server.address().port + path)
  const read = async (path) => {
    const response = await get(path)
    assert.equal(response.status, 200, path)
    return response.text()
  }
  assert.equal(new Set(pages.map((p) => p.id)).size, pages.length)
  for (const page of pages) {
    assert.match(page.id, /^[a-z][a-z0-9-]*$/)
    const html = await read('/' + page.id + '/index.html')
    assert.ok(html.includes('data-navigation="' + page.id + '"'))
    for (const section of page.sections || []) {
      assert.ok(html.includes('id="' + section.id + '"'), section.title)
    }
    for (const asset of page.assets) await read('/' + page.id + '/' + asset)
  }
  assert.equal(await read('/'), await read('/retrieval/index.html'))
  await read('/navigation.js')
  await read('/navigation.css')
  for (const blocked of ['/navigation.test.js', '/retrieval/metrics.test.js', '/README.md']) {
    assert.equal((await get(blocked)).status, 404)
  }
})
