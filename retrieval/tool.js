'use strict'

const RetrievalTool = (() => {
  const adapter = typeof module === 'undefined' ? Retrieval : require('./adapter')
  const calc = typeof module === 'undefined' ? { evaluate, mean } : require('./metrics')
  const slots = {
    query: '问题 ID',
    text: '问题文本',
    docs: '排名数组或有序列',
    document: '项内父文档 ID',
    chunk: '项内片段 ID',
    scores: '分数数组',
    score: '项内分数',
    grades: '等级对象',
    binary: '相关 ID 数组',
    labels: '逐位置等级',
    annotationId: '标注问题 ID',
  }
  const filters = {
    all: '全部问题',
    miss: '未命中',
    partial: '部分召回',
    short: '不足 K 条',
    labels: '位置标注',
  }
  const indicators = {
    hit: '命中率',
    precision: '精确率',
    recall: '召回率',
    rr: 'MRR',
    ndcg: 'nDCG',
    ap: 'MAP',
  }
  const parameters = {
    type: 'object',
    additionalProperties: false,
    required: ['action'],
    properties: {
      action: { type: 'string', enum: ['evaluate', 'map'] },
      k: { type: 'integer', minimum: 1, maximum: 100 },
      filter: { type: 'string', enum: Object.keys(filters) },
      queryId: { type: 'string' },
      mapping: {
        type: 'object',
        additionalProperties: false,
        properties: Object.fromEntries(
          Object.entries(slots).map(([k, description]) => [k, { type: 'string', description }]),
        ),
      },
      aliases: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['from', 'to'],
          properties: { from: { type: 'string' }, to: { type: 'string' } },
        },
      },
    },
  }
  const spec = {
    type: 'function',
    function: {
      name: 'evaluate_retrieval',
      description: '评估当前检索结果、筛选、定位问题，或草拟字段和文档身份映射',
      parameters,
    },
  }
  function validate(schema, value) {
    function requireValid(ok) {
      if (!ok) throw Error('工具参数无效，已取消操作')
    }
    if (schema.type === 'object') {
      requireValid(value && typeof value === 'object' && !Array.isArray(value))
      for (const key of schema.required || []) requireValid(Object.hasOwn(value, key))
      for (const [key, v] of Object.entries(value)) {
        requireValid(Object.hasOwn(schema.properties, key))
        validate(schema.properties[key], v)
      }
    } else if (schema.type === 'array') {
      requireValid(Array.isArray(value) && value.length <= 100)
      value.forEach((v) => validate(schema.items, v))
    } else if (schema.type === 'boolean') requireValid(typeof value === 'boolean')
    else if (schema.type === 'integer')
      requireValid(Number.isInteger(value) && value >= schema.minimum && value <= schema.maximum)
    else
      requireValid(
        typeof value === 'string' && value.length <= 256 && (!schema.enum || schema.enum.includes(value)),
      )
  }
  function checked(name, args) {
    if (name !== spec.function.name) throw Error('仅允许检索质量评估工具')
    validate(parameters, args)
    const allowed =
      args.action === 'map' ? ['action', 'mapping', 'aliases'] : ['action', 'filter', 'k', 'queryId']
    if (Object.keys(args).some((k) => !allowed.includes(k))) throw Error('请分开执行映射和评估')
    return args
  }
  function local(text) {
    const assignment = /([\w]+)\s*=\s*([^,，\s]+)/g
    const entries = [...text.matchAll(assignment)].filter((m) => Object.hasOwn(slots, m[1]))
    if (entries.length)
      return { action: 'map', mapping: Object.fromEntries(entries.map((m) => [m[1], m[2]])) }
    const alias = text.match(/(?:把|将|文档)?\s*([\w.-]+)\s*(?:映射为|映射到|→|->)\s*([\w.-]+)/)
    if (alias) return { action: 'map', aliases: [{ from: alias[1], to: alias[2] }] }
    if (/映射|适配|匹配列/.test(text)) return { action: 'map' }
    const k = text.match(/(?:top\s*|前\s*|\bK\s*[=为]?\s*)(-?\d+)/i)
    const q = text.match(/(?:#|样本\s*|问题编号\s*)([\w.-]+)/)
    const filter = /未命中|没命中/.test(text)
      ? 'miss'
      : /部分召回/.test(text)
        ? 'partial'
        : /不足/.test(text)
          ? 'short'
          : /位置标注/.test(text)
            ? 'labels'
            : /全部|清除筛选/.test(text)
              ? 'all'
              : undefined
    if (!k && !q && !filter && !/评估|计算|指标|召回率/.test(text))
      throw Error('本地支持 Top 5、未命中、#012、建议映射或 x → D1。')
    const args = { action: 'evaluate' }
    if (k) args.k = Number(k[1])
    if (filter) args.filter = filter
    if (q) args.queryId = q[1]
    return args
  }
  function run(args, ctx) {
    checked(spec.function.name, args)
    if (args.action === 'map') {
      const filled = Object.entries(ctx.mapping || {}).filter(([, value]) => value !== '')
      const m = { ...adapter.suggest(ctx.raw, ctx.gold), ...Object.fromEntries(filled), ...args.mapping }
      const identity = { ...m.identity }
      if (args.aliases) {
        const docs = new Map(Object.entries(identity.documents || {}))
        for (const { from, to } of args.aliases) {
          if (!from.trim() || !to.trim()) throw Error('身份映射 ID 不能为空')
          docs.set(from, to)
        }
        identity.documents = Object.fromEntries(docs)
      }
      return { draft: { ...m, identity } }
    }
    const k = args.k ?? ctx.k
    const rows = ctx.data.map((r) => calc.evaluate(r, k))
    const summary = Object.fromEntries(Object.keys(indicators).map((key) => [key, calc.mean(rows, key)]))
    if (args.queryId && !rows.some((r) => r.id === args.queryId)) throw Error('找不到问题 #' + args.queryId)
    const filter = args.queryId ? 'all' : (args.filter ?? ctx.filter)
    const visible = rows.filter(
      (r) =>
        ({
          all: true,
          miss: !r.hit,
          partial: r.recall > 0 && r.recall < 1,
          short: r.docs.length < k,
          labels: !r.truth,
        })[filter],
    )
    return { k, rows, summary, filter, visible, selected: args.queryId || ctx.selected }
  }
  return { spec, slots, filters, indicators, checked, validate, local, run }
})()
if (typeof module !== 'undefined') module.exports = RetrievalTool
