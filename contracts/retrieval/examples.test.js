// Contract examples only. No user files or runtime adapter are loaded here.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const {parseDataset, evaluate} = require('../../retrieval/metrics.js')
const {cases, policy, expected} = require('./examples.json')
const target = JSON.parse(fs.readFileSync(path.join(__dirname,'projected.jsonl'),'utf8'))
const at = (value,keys) => keys.reduce((node,key)=>node[key],value)

for (const {raw,template:t,normalized:n,annotation,identity} of cases) {
  const id = at(raw,t.queryId)
  const gold = annotation || raw
  if (annotation) assert.equal(id,at(gold,t.annotationId))
  assert.equal(id,n.query.id)
  assert.equal(at(gold,t.text),n.query.text)
  assert.deepEqual(at(gold,t.grades),n.judgments.qrels)
  if (identity) {
    assert.equal(identity.version,n.source.identityMap)
    for (const key of ['system','corpus','splitter']) assert.equal(identity[key],n.run[key])
    const hits = at(raw,t.items).map((entry,i)=>{
      const externalDocument = at(entry,t.document)
      const externalChunk = at(entry,t.chunk)
      return {rank:i+1,externalDocument,externalChunk,
        document:identity.documents[externalDocument],chunk:identity.chunks[externalChunk],
        score:{value:at(entry,t.score),kind:t.kind,direction:t.direction}}
    })
    assert.deepEqual(hits,n.hits)
  } else {
    assert.deepEqual(at(raw,t.documents),n.hits.map(h=>h.document))
  }
  const docs = [...new Set(n.hits.map(h=>h.document))]
  const row = {id,question:n.query.text,retrieved_doc_ids:docs,qrels:n.judgments.qrels}
  assert.deepEqual(row,target)
  const scores = evaluate(parseDataset(JSON.stringify(row))[0],policy.k)
  for (const [key,value] of Object.entries(expected)) {
    assert.ok(Math.abs(scores[key]-value)<1e-10,key)
  }
}
console.log('Both retrieval fixtures match the projected row and five expected scores.')
