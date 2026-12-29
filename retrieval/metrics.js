'use strict'

function parseDataset(text) {
  const ids = new Set()
  const rows = []
  function id(value) {
    if (Number.isSafeInteger(value)) return String(value)
    if (typeof value === 'string' && value.trim() && value === value.trim()) return value
    throw Error('ID 应为非空字符串或安全整数，不能带首尾空格')
  }
  function list(values) {
    if (!Array.isArray(values)) throw Error('文档 ID 需要用数组表示')
    const result = values.map(id)
    if (new Set(result).size !== result.length) throw Error('文档 ID 重复')
    return result
  }
  function grade(v) {
    if (!Number.isInteger(v) || v < 0 || v > 100) throw Error('标注须为 0 到 100 的整数')
    return v
  }
  for (const [i, line] of text.split('\n').entries()) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line)
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw Error('需要一个 JSON 对象')
      const key = id(item.id ?? item.query_id)
      if (ids.has(key)) throw Error('问题 ID 重复')
      ids.add(key)
      const fields = ['qrels','relevant_doc_ids','relevance_labels'].filter(k => Object.hasOwn(item,k))
      if (fields.length !== 1) throw Error('请提供且只提供一种相关性标注')
      let truth = null, labels, docs
      if (fields[0] === 'relevance_labels') {
        if (!Array.isArray(item.relevance_labels) || !item.relevance_labels.length) throw Error('位置标注数组不能为空')
        labels = item.relevance_labels.map(grade)
        docs = item.retrieved_doc_ids === undefined ? labels.map(()=>null) : list(item.retrieved_doc_ids)
        if (docs.length !== labels.length) throw Error('检索列表和标注数量不一致')
      } else {
        docs = list(item.retrieved_doc_ids)
        if (fields[0] === 'qrels') {
          const q = item.qrels
          if (!q || typeof q !== 'object' || Array.isArray(q)) throw Error('qrels 应为文档 ID 到等级的对象')
          truth = new Map(Object.entries(q).map(([k,v])=>[id(k),grade(v)]))
        } else {
          truth = new Map(list(item.relevant_doc_ids).map(d=>[d,1]))
        }
        if (![...truth.values()].some(v=>v>0)) throw Error('完整标注至少需要一篇相关文档')
        labels = docs.map(d=>truth.get(d) ?? 0)
      }
      rows.push({id:key, question:typeof item.question === 'string' ? item.question : '', docs, labels, truth})
    } catch (error) {
      throw Error('第 '+(i+1)+' 行 · '+(error instanceof SyntaxError ? 'JSON 格式错误' : error.message))
    }
  }
  if (!rows.length) throw Error('文件中没有记录')
  return rows
}

function evaluate(row,k) {
  const {labels,docs,truth} = row
  const positives = truth ? [...truth.keys()].filter(d=>truth.get(d)>0) : null
  const head = labels.slice(0,k)
  const hits = head.filter(x=>x>0).length
  const first = head.findIndex(x=>x>0)
  const dcg = values => values.reduce((sum,x,i)=>sum+(2**x-1)/Math.log2(i+2),0)
  const ideal = positives?.length ? dcg([...truth.values()].sort((a,b)=>b-a).slice(0,k)) : 0
  const found = new Set(docs.slice(0,k))
  const missing = positives?.filter(d=>!found.has(d)) ?? null
  let foundCount=0
  const sumPrecision=head.reduce((sum,v,i)=>v>0 ? sum+(++foundCount)/(i+1) : sum,0)
  const ap=positives?.length ? sumPrecision/Math.min(k,positives.length) : null
  return {...row,missing,hits,ap,hit:Number(hits>0),precision:hits/k,
    recall:positives?.length ? hits/positives.length : null,
    rr:first<0 ? 0 : 1/(first+1),
    ndcg:ideal && labels.length>=k ? dcg(head)/ideal : null}
}

function mean(rows,metric) {
  const values = rows.map(r=>r[metric]).filter(v=>v!==null)
  return {n:values.length,value:values.length ? values.reduce((a,b)=>a+b,0)/values.length : null}
}
if (typeof module !== 'undefined') module.exports = {parseDataset,evaluate,mean}
