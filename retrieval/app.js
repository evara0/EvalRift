'use strict'
const sample = [
  {
    id: '012',
    question: '退款到账需要多久？',
    retrieved_doc_ids: ['退款流程', '退款条件', '支付方式', '到账时限', '账户管理'],
    qrels: { 到账时限: 2, 退款流程: 1, 退款条件: 0 },
  },
  {
    id: '031',
    question: '团队账户可以试用吗？',
    retrieved_doc_ids: ['个人试用', '注册流程', '账户管理', '团队试用', '团队定价'],
    relevant_doc_ids: ['团队试用'],
  },
  {
    id: '052',
    question: '报表能导出哪些格式？',
    retrieved_doc_ids: ['导出格式', '报表权限', '报表下载', '模板', '批量操作'],
    relevant_doc_ids: ['导出格式', '报表下载'],
  },
  {
    id: '058',
    question: '新用户试用期有多长？',
    retrieved_doc_ids: ['账户管理', '个人试用'],
    relevant_doc_ids: ['个人试用'],
  },
  {
    id: '063',
    question: '如何更改显示名称？',
    retrieved_doc_ids: ['个人设置', '昵称规范', '隐私设置'],
    relevance_labels: [2, 1, 0],
  },
  { id: '074', question: '归档的文件如何恢复？', retrieved_doc_ids: [], relevant_doc_ids: ['恢复文件'] },
]
const $ = (id) => document.getElementById(id)
const tool = RetrievalTool
const icons = {
  file: 'M5 2h9l5 5v15H5z M14 2v6h5M8 12h8m-8 3h8m-8 3h8',
  sheet: 'M5 2h9l5 5v15H5z M14 2v6h5M8 12h8v6H8zM12 12v6M8 15h8',
  warning: 'M12 2 1 21h22L12 2ZM12 9v5m0 3v.2',
  agree: 'm2 12 5 5L17 7m-6 8 2 2L23 7',
  split: 'M12 21v-8L4 5m0 6V5h6m2 8 8-8m-6 0h6v6',
  model: 'M5 5h14v14H5z M9 9h6v6H9z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3',
  settings: 'M3 7h3m4 0h11M3 17h11m4 0h3M10 7a2 2 0 1 0-4 0 2 2 0 0 0 4 0M18 17a2 2 0 1 0-4 0 2 2 0 0 0 4 0',
  right: 'm9 5 7 7-7 7',
  close: 'M6 6l12 12M6 18 18 6',
  filter: 'M3 5h18l-7 8v5l-4 2v-7Z',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5',
  download: 'M12 3v13m-5-5 5 5 5-5M4 15v5h16v-5',
  search: 'M16 16l5 5M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',
  down: 'm6 9 6 6 6-6',
  send: 'M12 20V4m-7 7 7-7 7 7',
  db: 'M4 6c0-5 16-5 16 0S4 11 4 6v12c0 5 16 5 16 0V6M4 12c0 5 16 5 16 0',
  spark: 'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M19 2v6m-3-3h6',
}
function icon(el, key) {
  el.innerHTML =
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    icons[key] +
    '"/></svg>'
}
document.querySelectorAll('[data-icon]').forEach((el) => icon(el, el.dataset.icon))
function add(el, tag, text = '', style = '') {
  const node = document.createElement(tag)
  node.className = style
  node.textContent = text
  el.append(node)
  return node
}
const fmt = (v, key) =>
  v == null ? '—' : ['hit', 'precision', 'recall'].includes(key) ? (v * 100).toFixed(1) + '%' : v.toFixed(3)
let state,
  draft,
  page = 0,
  model = false,
  generation = 0
for (const [key, label] of Object.entries(tool.filters)) add($('filter'), 'option', label).value = key
document
  .querySelectorAll('[data-close]')
  .forEach((btn) => (btn.onclick = () => btn.closest('dialog').close()))
$('help').onclick = () => $('guide').showModal()

function setPanel(open) {
  $('panel').hidden = !open
  $('assistant').setAttribute('aria-expanded', String(open))
  if (open) {
    $('prompt').focus({ preventScroll: true })
    $('messages').scrollTop = $('messages').scrollHeight
  }
}
$('assistant').onclick = () => setPanel($('panel').hidden)
$('closePanel').onclick = () => {
  setPanel(false)
  $('assistant').focus()
}
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('panel').hidden) $('closePanel').click()
})
document.addEventListener('pointerdown', (event) => {
  if (!$('panel').hidden && !event.target.closest('#panel,#assistant')) setPanel(false)
})

function detail(r) {
  const box = add($('list'), 'div', '', 'detail')
  const k = state.k
  const info = r.truth ? '完整标注' : '位置标注 · 召回率、nDCG 和 MAP 不适用'
  add(
    box,
    'small',
    info +
      '　·　原始返回 ' +
      r.record.hits.length +
      ' 条　·　RR@' +
      k +
      ' ' +
      fmt(r.rr, 'rr') +
      '　·　nDCG ' +
      fmt(r.ndcg, 'ndcg'),
  )
  const tiles = add(box, 'div', '', 'rank')
  r.docs.slice(0, Math.max(k, 5)).forEach((doc, i) => {
    const relevant = r.labels[i] > 0,
      outside = i >= k
    const tile = add(tiles, 'div', '', 'tile ' + (relevant ? (outside ? 'warn' : 'good') : ''))
    add(tile, 'small', '第 ' + (i + 1) + ' 名 · ' + (outside ? 'K 外' : relevant ? '命中' : '未命中'))
    add(tile, 'b', doc ?? '位置 ' + (i + 1))
    add(tile, 'small', '等级 ' + r.labels[i] + ' · 原位 ' + r.ranks[i].join('/'))
  })
  if (!r.docs.length) add(box, 'p', '本次检索没有返回文档。', 'warn')
  if (r.missing?.length)
    add(
      box,
      'p',
      r.missing
        .map((doc) => {
          const index = r.docs.indexOf(doc)
          return '「' + doc + '」' + (index === -1 ? '未返回' : '排在第 ' + (index + 1) + ' 名')
        })
        .join('，'),
      'warn',
    )
  if (r.truth && r.ndcg === null) add(box, 'small', '返回不足 ' + k + ' 篇，nDCG 不适用。')
  const more = add(box, 'details')
  add(more, 'summary', '查看全部原始命中与标注')
  more.ontoggle = () => {
    if (more.open && !more.querySelector('p')) {
      const text = add(more, 'p', JSON.stringify(r.record, null, 2), 'sub')
      text.classList.add('json')
    }
  }
}
function list() {
  const keyword = $('search').value.trim().toLowerCase()
  const visible = state.visible.filter((r) => (r.id + ' ' + r.question).toLowerCase().includes(keyword))
  $('count').textContent =
    visible.length === state.data.length ? String(visible.length) : visible.length + ' / ' + state.data.length
  $('list').replaceChildren()
  if (!visible.length) add($('list'), 'p', '没有匹配的问题，请调整筛选或搜索。', 'detail')
  const slice = visible.slice(page * 25, page * 25 + 25)
  if (!slice.some((r) => r.id === state.selected)) state.selected = null
  for (const r of slice) {
    const btn = add($('list'), 'button', '', r.hit ? 'row' : 'row missed')
    const open = state.selected === r.id
    btn.setAttribute('aria-expanded', String(open))
    const title = add(btn, 'span', '', 'question')
    if (r.question && r.question !== r.id) add(title, 'small', '#' + r.id)
    add(title, 'span', r.question || r.id)
    const hit = add(btn, 'span', '', 'hit')
    hit.title = '按排名从左到右，绿色为命中，灰色为未命中，虚线为未返回'
    if (state.k <= 10) {
      const strip = add(hit, 'span', '', 'strip')
      strip.setAttribute('aria-hidden', 'true')
      for (let i = 0; i < state.k; i++)
        add(strip, 'i', '', i >= r.docs.length ? 'empty' : r.labels[i] > 0 ? 'found' : '')
    }
    add(hit, 'span', r.hits + ' / ' + state.k)
    add(btn, 'span', fmt(r.recall, 'recall'), r.recall === 0 ? 'zero' : r.recall === null ? 'muted' : '')
    add(btn, 'span', fmt(r.ndcg, 'ndcg'), 'ndcg' + (r.ndcg === null ? ' muted' : ''))
    icon(add(btn, 'span', '', 'arrow'), 'down')
    btn.onclick = () => {
      state.selected = open ? null : r.id
      list()
      $('list').querySelectorAll('.row')[slice.indexOf(r)].focus({ preventScroll: true })
    }
    if (open) detail(r)
  }

  $('pager').hidden = visible.length <= 25
  $('prev').disabled = !page
  $('next').disabled = (page + 1) * 25 >= visible.length
  $('page').textContent = page + 1 + ' / ' + Math.ceil(visible.length / 25)
}
function render() {
  $('source').textContent = state.name
  $('source').title = state.name
  $('guideTitle').textContent = '全部指标 · Top ' + state.k
  $('filter').value = state.filter
  $('cuts').replaceChildren()
  for (const k of [...new Set([1, 3, 5, 10, state.k])].sort((a, b) => a - b)) {
    const btn = add($('cuts'), 'button', 'Top ' + k)
    btn.setAttribute('aria-pressed', String(k === state.k))
    btn.onclick = () => {
      execute({ action: 'evaluate', k })
      $('cuts').querySelector('[aria-pressed=true]').focus({ preventScroll: true })
    }
  }
  $('stats').replaceChildren()
  $('allStats').replaceChildren()
  for (const [key, title] of Object.entries(tool.indicators)) {
    const { value, n } = state.summary[key]
    const score = fmt(value, key)
    const coverage = n + ' / ' + state.rows.length
    const line = add($('allStats'), 'div', '', 'scoreLine')
    add(line, 'span', title + '@' + state.k)
    add(line, 'b', score)
    add(line, 'span', coverage)
    if (!['hit', 'precision', 'recall'].includes(key)) continue
    const stat = add($('stats'), 'div', '', 'stat ' + key + 'Stat')
    const ring = $('progressRing').content.cloneNode(true)
    ring.querySelector('.arc').setAttribute('stroke-dasharray', (value ?? 0) * 100 + ' 100')
    if (!value) ring.querySelector('.arc').remove()
    stat.append(ring)
    const body = add(stat, 'div')
    add(body, 'span', title)
    add(body, 'b', score)
    add(body, 'small', n === state.rows.length ? '全部 ' + n + ' 题' : n + ' 题适用')
    stat.title = title + '@' + state.k + ' · ' + coverage + ' 题适用'
    stat.setAttribute('aria-label', stat.title + ' · ' + score)
  }
  const missed = state.rows.filter((r) => !r.hit).length
  const onlyMissed = state.filter === 'miss'
  $('missed').textContent = onlyMissed ? '查看全部' : missed ? missed + ' 题未命中' : '全部命中'
  $('missed').disabled = !missed && !onlyMissed
  $('missed').setAttribute('aria-pressed', String(onlyMissed))
  $('assistantSummary').textContent =
    'Top ' + state.k + ' 共 ' + state.rows.length + ' 题，' + (missed ? missed + ' 题未命中。' : '全部命中。')
  list()
}
function execute(args) {
  const result = tool.run(args, state)
  Object.assign(state, result)
  page = 0
  if (args.queryId || args.filter) $('search').value = ''
  if (args.queryId) page = Math.floor(result.rows.findIndex((r) => r.id === args.queryId) / 25)
  render()
  if (args.queryId) $('list').querySelector('[aria-expanded=true]')?.scrollIntoView({ block: 'nearest' })
}
function chat(text, style = '') {
  add($('messages'), 'p', text, style)
  $('messages').scrollTop = $('messages').scrollHeight
}
function commit(input, data) {
  generation++
  const current = { ...input, data, k: state?.k ?? 3, filter: 'all', selected: null }
  state = { ...current, ...tool.run({ action: 'evaluate' }, current) }
  $('search').value = ''
  page = 0
  render()
  $('messages').replaceChildren()
}
function demo() {
  const mapping = { ...Retrieval.suggest(sample), scope: 'complete' }
  commit(
    { name: '客户服务知识库 · 合成示例', raw: sample, mapping },
    Retrieval.adapt(sample, mapping, null, 'demo@1'),
  )
}
$('prev').onclick = () => {
  page--
  list()
}
$('next').onclick = () => {
  page++
  list()
}
$('missed').onclick = () => execute({ action: 'evaluate', filter: state.filter === 'miss' ? 'all' : 'miss' })
$('filter').onchange = () => execute({ action: 'evaluate', filter: $('filter').value })
$('search').oninput = () => {
  page = 0
  list()
}

function download(name, text) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
$('template').onclick = () =>
  download('evalrift-template.jsonl', sample.map((r) => JSON.stringify(r)).join('\n'))
$('export').onclick = () =>
  download(
    'retrieval-top' + state.k + '.json',
    JSON.stringify(
      {
        policy: { k: state.k, threshold: 1, unit: 'document-or-position', deduplicate: 'first-before-cut' },
        name: state.name,
        goldName: state.goldName,
        mapping: state.mapping,
        summary: state.summary,
        records: state.rows.map(({ record }) => record),
        results: state.rows.map(
          ({ id, docs, ranks, labels, hits, missing, hit, precision, recall, rr, ndcg, ap }) => ({
            id,
            docs,
            ranks,
            labels,
            hits,
            missing,
            hit,
            precision,
            recall,
            rr,
            ndcg,
            ap,
          }),
        ),
      },
      null,
      2,
    ),
  )

function editMapping(target, mapping = target.mapping, message = '') {
  const sources = target.sources || [{ name: target.name, rows: target.raw, workbookId: target.workbookId, mapping }]
  openMapping(sources, mapping.identity, target.memorySource, message)
}
$('edit').onclick = () => editMapping(state)

function openMapping(input, identity, memoryName = '', message = '') {
  setPanel(false)
  const sources = input.map((source) => {
    const mapping = { ...(source.mapping || (input.length === 1 ? Retrieval.suggest(source.rows) : {})) }
    for (const key of ['docs', 'scores', 'grades', 'binary', 'labels']) {
      if (typeof mapping[key] === 'string' && mapping[key]) mapping[key] = mapping[key].split(',')
    }
    return { ...source, mapping }
  })
  draft = { name: sources.map((s) => s.name).join(' + '), importId: crypto.randomUUID() }
  resetFiles()
  $('mapping').scrollTop = 0
  const root = $('multiMapping')
  const header = $('mappingTitle').parentElement
  header.querySelector('.multiActions')?.remove()
  const actions = add(header, 'div', '', 'multiActions')
  header.insertBefore(actions, header.querySelector('[data-close]'))
  const undo = add(actions, 'button', '撤销建议', 'link')
  undo.disabled = true
  const recommend = add(actions, 'button', '', 'multiRecommend')
  icon(add(recommend, 'span'), 'spark')
  recommend.append('Agent 智能映射')
  const status = root.querySelector('.multiStatus')
  status.textContent = message
  const groups = root.querySelector('.multiLayout')
  groups.replaceChildren()
  const panel = add(groups, 'section', '', 'fieldPanel')
  const heading = add(panel, 'strong')
  const fieldHelp = add(panel, 'small', '', 'fieldHelp')
  const filter = add(panel, 'div', '', 'fieldSearch')
  icon(add(filter, 'span'), 'search')
  const search = add(filter, 'input')
  const list = add(panel, 'div', '', 'fieldList')
  const hitInfo = new Map()
  const kinds = { binary: '相关文档', grades: '文档等级', labels: '位置等级' }
  const judgments = Object.keys(kinds)
  const inferred = new Map(sources.map((source) => [source, new Map()]))
  const confirmed = new Map(sources.map((source, i) => [source, new Set(
    input[i].mapping ? judgments.flatMap((key) => valuesFor(source, key)) : [],
  )]))
  for (const source of sources) {
    if (input.length !== 1 || input[0].mapping) continue
    const initial = judgments.flatMap((key) => valuesFor(source, key).map((path) => [key, path]))
    for (const [key, path] of initial) {
      const kind = infer(source, path)
      if (kind && kind !== key) {
        source.mapping[key] = valuesFor(source, key).filter((value) => value !== path)
        source.mapping[kind] = [...valuesFor(source, kind), path]
      }
    }
  }
  let active = 'docs'
  const collapsed = new Set()

  search.type = 'search'
  search.placeholder = '搜索字段或来源'
  search.setAttribute('aria-label', '搜索字段或来源')
  const fields = {
    query: '问题关联键', docs: '检索结果', judgment: '相关性标注',
  }
  const nested = { document: '文档 ID', chunk: '片段 ID（可选）', score: '分数（可选）' }
  let revision = 0
  let lastSuggestions = []
  const profiles = new Map()
  const edits = new Map(sources.map((source) => [source, new Set()]))
  const manual = new Map(sources.map((source) => [source, new Set()]))
  function sourceTitle(source) {
    return source.workbookId ? source.name.replace(/(\.xlsx?) · /i, '$1 / ') : source.name
  }
  function valuesFor(source, key) {
    const value = source.mapping[key] || []
    return Array.isArray(value) ? value : [value]
  }
  function infer(source, path) {
    const cache = inferred.get(source)
    if (!cache.has(path)) cache.set(path, Retrieval.inferJudgment(source.rows, path))
    return cache.get(path)
  }
  function selectedKind(source, path) {
    return judgments.find((key) => valuesFor(source, key).includes(path))
  }
  function needsKind(source, path) {
    return !confirmed.get(source).has(path) && !infer(source, path)
  }
  function renderKinds(group, source, path, index) {
    const current = selectedKind(source, path)
    const pending = needsKind(source, path)
    const options = add(group, 'div', '', 'judgmentKinds')
    options.setAttribute('role', 'radiogroup')
    options.setAttribute('aria-label', sourceTitle(source) + ' · ' + path + ' 的标注类型')
    for (const [kind, title] of Object.entries(kinds)) {
      const option = add(options, 'label')
      const radio = add(option, 'input')
      radio.type = 'radio'
      radio.name = 'kind-' + index
      radio.value = kind
      radio.checked = !pending && current === kind
      add(option, 'span', title)
      radio.onchange = () => {
        confirmed.get(source).add(path)
        if (current !== kind) {
          source.mapping[current] = valuesFor(source, current).filter((value) => value !== path)
          source.mapping[kind] = [...valuesFor(source, kind), path]
          markManual(source, current)
        }
        markManual(source, kind)
        renderFields()
        list.querySelector('input[name="' + radio.name + '"]:checked')?.focus({ preventScroll: true })
      }
    }
  }
  function markManual(source, key) {
    revision++
    manual.get(source).add(key)
    if (profiles.get(source)?.suggestions.some((item) => item.key === key)) edits.get(source).add(key)
  }
  function syncHits(source) {
    const paths = valuesFor(source, 'docs')
    const signature = JSON.stringify(paths)
    const previous = hitInfo.get(source)
    if (signature === previous?.signature) return
    const info = paths.length ? Retrieval.inspectHits(source.rows, paths) : null
    const editing = !previous && input[sources.indexOf(source)].mapping
    for (const key of Object.keys(nested)) {
      const saved = source.mapping[key]
      source.mapping[key] = editing && (saved === '' || info?.candidates.includes(saved)) ? saved : info?.[key] || ''
      if (previous) manual.get(source).delete(key)
    }
    hitInfo.set(source, { ...info, signature })
  }
  function renderHitOptions(parent, source, info) {
    const box = add(parent, 'fieldset', '', 'hitOptions')
    add(box, 'legend', '补充命中字段')
    add(box, 'small', sourceTitle(source) + ' · ' + valuesFor(source, 'docs').join('、'))
    if (!info.candidates.length) {
      add(box, 'p', '未找到所有命中项共有的字段，请检查检索结果数据。')
      return
    }
    for (const [key, title] of Object.entries(nested)) {
      const group = add(box, 'div', '', 'hitOptionGroup')
      add(group, 'strong', info.repeated && key === 'chunk' ? '片段 ID（同文档多次命中）' : title)
      for (const path of key === 'document' ? info.candidates : ['', ...info.candidates]) {
        const label = add(group, 'label')
        const radio = add(label, 'input')
        radio.type = 'radio'
        radio.name = 'hit-' + sources.indexOf(source) + '-' + key
        radio.checked = source.mapping[key] === path
        add(label, 'span', path || '不使用')
        radio.onchange = () => {
          source.mapping[key] = path
          markManual(source, key)
          validateConflict()
        }
      }
    }
  }
  function selectPath(source, key, path, checked) {
    if (key === 'judgment') {
      key = checked ? infer(source, path) || 'binary' : selectedKind(source, path)
      confirmed.get(source).delete(path)
    }
    markManual(source, key)
    const current = valuesFor(source, key)
    source.mapping[key] = key === 'query'
      ? checked ? path : ''
      : checked ? [...current, path] : current.filter((value) => value !== path)
    status.textContent = ''
    renderFields()
  }
  function activate(key, reveal = false) {
    active = key
    search.value = ''
    list.scrollTop = 0
    renderFields()
    groups.querySelector('.isActive .fieldTrigger').focus({ preventScroll: true })
    if (reveal) panel.scrollIntoView({ block: 'nearest' })
  }
  function renderFields() {
    const top = list.scrollTop
    for (const source of sources) syncHits(source)
    groups.replaceChildren()
    heading.textContent = '选择字段：' + fields[active]
    fieldHelp.textContent = active === 'query' ? '可选 ID 或唯一的问题文本，各来源的值需一致。'
      : active === 'judgment' ? '勾选字段后，在该字段下方确认标注类型。'
      : active === 'docs' ? '可按排名顺序勾选多个检索结果字段。' : ''
    for (const [key, title] of Object.entries(fields)) {
      const row = add(groups, 'div', '', 'fieldRow' + (key === active ? ' isActive' : ''))
      const trigger = add(row, 'button', title, 'fieldTrigger')
      trigger.setAttribute('aria-label', '选择字段：' + title)
      trigger.setAttribute('aria-pressed', key === active)
      const control = add(row, 'div', '', 'fieldControl')
      row.onclick = (event) => {
        if (!event.target.closest('.fieldChip button')) activate(key)
      }
      for (const source of sources) {
        const paths = key === 'judgment' ? judgments.flatMap((kind) => valuesFor(source, kind)) : valuesFor(source, key)
        for (const path of paths) {
          const name = sourceTitle(source) + ' · ' + path
          const chip = add(control, 'span', '', 'fieldChip')
          add(chip, 'span', name)
          if (key === 'judgment') {
            const pending = needsKind(source, path)
            add(chip, 'span', pending ? '待确认' : kinds[selectedKind(source, path)], pending ? 'kindBadge pending' : 'kindBadge')
          }
          const remove = add(chip, 'button', '×', 'quiet')
          remove.setAttribute('aria-label', '移除' + title + ' ' + name)
          remove.onclick = () => selectPath(source, key, path, false)
        }
      }
      if (!control.children.length) add(control, 'span', '未映射', 'muted')
    }
    groups.append(panel)
    renderChoices()
    list.scrollTop = top
    validateConflict()
  }
  function renderSuggestion(section, source, suggestion, title) {
    const key = suggestion.key
    const labels = { difference: '模型与规则分歧', supplement: '模型补充', agreement: '模型与规则一致', rule: '规则匹配', memory: '历史记忆' }
    const info = add(section, 'p', source.name + ' · ' + (labels[suggestion.origin] || suggestion.source) + ' · ' + (suggestion.path || '留空') + (suggestion.warning ? ' · ' + suggestion.warning : ''), 'pickReason')
    info.dataset.origin = suggestion.origin
    if (suggestion.origin === 'difference') add(section, 'p', '规则 · ' + suggestion.rulePath + ' / 模型 · ' + suggestion.modelPath, 'pickReason')
    if (suggestion.path && sourceValue(source.mapping[key]) !== suggestion.path &&
        !(judgments.includes(key) && selectedKind(source, suggestion.path))) {
      const action = add(section, 'button', '应用 ' + source.name + ' 的建议')
      action.onclick = () => {
        if (manual.get(source).has(key) && !confirm('覆盖手动选择的「' + title + '」？')) return
        const docs = source.mapping.docs || []
        if (suggestion.parent && !(Array.isArray(docs) ? docs : [docs]).includes(suggestion.parent)) {
          status.textContent = '请先选择命中项所属的检索结果字段。'
          return
        }
        lastSuggestions = [{ source, key, value: suggestion.path, before: source.mapping[key] }]
        source.mapping[key] = suggestion.path
        manual.get(source).delete(key)
        undo.disabled = false
        revision++
        renderFields()
      }
    }
  }
  function renderChoices() {
    const key = active
    list.replaceChildren()
    let index = 0
    for (const source of sources) {
      const query = search.value.trim().toLowerCase()
      const choices = Retrieval.fields(source.rows)
        .filter((path) => !query || (sourceTitle(source) + ' ' + path).toLowerCase().includes(query))
      if (!choices.length) continue
      const group = add(list, 'details')
      group.open = Boolean(query) || !collapsed.has(source)
      group.ontoggle = () => {
        if (!query && group.isConnected) {
          if (group.open) collapsed.delete(source)
          else collapsed.add(source)
        }
      }
      const summary = add(group, 'summary')
      icon(add(summary, 'span'), 'down')
      summary.append(sourceTitle(source))
      const info = hitInfo.get(source)
      if (key === 'docs' && info.ambiguous && choices.some((path) => valuesFor(source, 'docs').includes(path)))
        renderHitOptions(group, source, info)
      for (const path of choices) {
        const label = add(group, 'label', '', 'multiOption')
        const box = add(label, 'input')
        box.type = 'checkbox'
        box.checked = key === 'judgment' ? Boolean(selectedKind(source, path)) : valuesFor(source, key).includes(path)
        add(label, 'span', path)
        box.onchange = () => {
          selectPath(source, key, path, box.checked)
          const next = [...list.querySelectorAll('input')].find((el) => el.dataset.index === box.dataset.index)
          next?.focus({ preventScroll: true })
        }
        box.dataset.index = source.name + '\n' + path
        if (key === 'judgment' && box.checked) renderKinds(group, source, path, index++)
      }
      for (const suggestion of profiles.get(source)?.suggestions || []) {
        if (key === 'judgment' ? !judgments.includes(suggestion.key) : suggestion.key !== key) continue
        if (!query || choices.includes(suggestion.path)) renderSuggestion(group, source, suggestion, fields[key])
      }
    }
    if (!list.children.length) add(list, 'p', '未找到匹配字段')
  }
  search.oninput = () => {
    renderChoices()
    list.scrollTop = 0
  }
  undo.onclick = () => {
    for (const entry of lastSuggestions) {
      if (!manual.get(entry.source).has(entry.key) && sourceValue(entry.source.mapping[entry.key]) === entry.value)
        entry.source.mapping[entry.key] = entry.before
    }
    lastSuggestions = []
    undo.disabled = true
    revision++
    renderFields()
    status.textContent = '已撤销未被手动修改的建议。'
  }
  function sourceValue(value) { return Array.isArray(value) ? value.join('\u0000') : value || '' }
  recommend.onclick = async () => {
    recommend.disabled = true
    status.textContent = '正在分析字段结构…'
    const token = draft
    const requestedRevision = revision
    let fallback = false
    const proposed = []
    try {
      for (const source of sources) {
        const profile = MappingAgent.profile(source.rows)
        let suggestions = []
        let memories = []
        try { memories = MappingMemory.recall(await MappingMemory.transact(), profile, memoryName) } catch { /* Local storage is optional. */ }
        if (model && profile.fields.length) {
          try {
            const response = await fetch('/api/agent', {
              method: 'POST', headers: modelHeaders(),
              body: JSON.stringify(MappingAgent.payload(profile, memories)),
              signal: AbortSignal.timeout(32000),
            })
            if (!response.ok) throw Error('模型不可用')
            const result = await response.json()
            if (!Array.isArray(result.suggestions)) throw Error('建议无效')
            suggestions = result.suggestions
          } catch { fallback = true }
        }
        if (draft !== token || !$('mapping').open) return
        if (revision !== requestedRevision) {
          status.textContent = '映射已变化，请重新分析。'
          return
        }
        const recommendations = MappingAgent.recommend(profile, suggestions, memories)
        profiles.set(source, { profile, suggestions: recommendations })
        for (const suggestion of recommendations) {
          const docs = source.mapping.docs || proposed.find((entry) => entry.source === source && entry.key === 'docs')?.value
          const parents = Array.isArray(docs) ? docs : [docs]
          const isJudgment = judgments.includes(suggestion.key)
          if (isJudgment && (selectedKind(source, suggestion.path) ||
              proposed.some((item) => item.source === source && judgments.includes(item.key) && item.value === suggestion.path))) continue
          if ((fields[suggestion.key] || isJudgment) && suggestion.path && !suggestion.warning && !manual.get(source).has(suggestion.key) && !source.mapping[suggestion.key]?.length && (!suggestion.parent || parents.includes(suggestion.parent)))
            proposed.push({ source, key: suggestion.key, value: suggestion.path, before: source.mapping[suggestion.key] })
        }
      }
      if (proposed.length) revision++
      for (const entry of proposed) entry.source.mapping[entry.key] = entry.value
      lastSuggestions = proposed
      undo.disabled = !proposed.length
      renderFields()
      status.textContent = fallback ? '模型不可用，已使用本地建议，请核对。' : '字段建议已填入，请核对后确认。'
    } catch (err) {
      if (draft === token) status.textContent = '分析失败，请手动核对字段。' + err.message
    } finally { recommend.disabled = false }
  }
  let submissionError
  const error = root.querySelector('.mapError')
  const back = $('backToFields')
  const apply = $('apply')
  apply.onclick = () => {
    try {
      if (identity?.documents && !window.confirm('确认使用文档 ID 映射？\n' + JSON.stringify(identity.documents))) return
      const importId = draft.importId
      const { data, ...input } = Retrieval.prepareEvaluation(sources, identity, importId)
      const changes = sources.flatMap((source) => {
        const item = profiles.get(source)
        if (!item) return []
        const values = Object.fromEntries(Object.entries(source.mapping).map(([key, value]) => [key, Array.isArray(value) ? value.length === 1 ? value[0] : undefined : value]))
        return MappingMemory.corrections(item.profile, item.suggestions, edits.get(source), values, memoryName)
      })
      commit({ name: draft.name, ...input, imported: true, memorySource: memoryName }, data)
      if (changes.length) MappingMemory.transact((state) => MappingMemory.merge(state, changes, importId)).catch(() => {})
      $('mapping').close()
    } catch (err) {
      submissionError = { revision, message: err.message }
      error.textContent = err.message
      error.scrollIntoView({ block: 'nearest' })
    }
  }
  function preview(values) {
    const items = values.flatMap((value) => {
      if (typeof value === 'string' && value.trim().startsWith('[')) {
        try { return JSON.parse(value) } catch { /* Plain text */ }
      }
      return value
    })
    const text = items.slice(0, 8).map((v) => typeof v === 'object' ? JSON.stringify(v) : v).join(', ')
    return text.slice(0, 180) + (items.length > 8 || text.length > 180 ? '…' : '')
  }
  function validateConflict() {
    error.replaceChildren()
    apply.disabled = false
    back.hidden = true
    const missing = sources.find((source) => {
      const info = hitInfo.get(source)
      return info.ambiguous && (!source.mapping.document ||
        (info.repeated && source.mapping.document === info.document && !source.mapping.chunk))
    })
    if (missing) {
      error.textContent = sourceTitle(missing) + (missing.mapping.document
        ? ' · 同一问题多次命中相同文档，请补充片段 ID 或检查重复记录。'
        : ' · 无法确定文档 ID，请在检索结果中补充命中字段。')
      apply.disabled = true
      back.hidden = false
      back.onclick = () => {
        collapsed.delete(missing)
        activate('docs', true)
        list.querySelectorAll('details')[sources.indexOf(missing)]?.querySelector('.hitOptions input')?.focus()
      }
      return
    }
    if (sources.some((source) => judgments.some((key) => valuesFor(source, key).some((path) => needsKind(source, path))))) {
      apply.disabled = true
      error.textContent = '请点击「相关性标注」，在勾选的字段下方确认类型。数字数组可能是文档 ID，也可能是位置等级。'
      back.hidden = false
      back.onclick = () => {
        for (const source of sources) collapsed.delete(source)
        activate('judgment', true)
        list.querySelector('.judgmentKinds:not(:has(:checked)) input')?.focus()
      }
      return
    }
    if (submissionError?.revision === revision) {
      error.textContent = submissionError.message
      return
    }
    if (sources.length === 1) return
    try {
      Retrieval.mergeSources(sources)
    } catch (err) {
      if (!err.conflictingResults) return
      const title = add(error, 'strong')
      icon(add(title, 'span'), 'warning')
      title.append('问题 ' + err.question + ' 存在多份检索结果')
      for (const result of err.conflictingResults) {
        const row = add(error, 'div')
        add(row, 'span', result.origin)
        add(row, 'span', preview(result.values))
      }
      back.onclick = () => activate('docs', true)
      back.hidden = false
      apply.disabled = true
    }
  }
  renderFields()
  if (!$('mapping').open) $('mapping').showModal()
}
$('load').onclick = () => {
  setPanel(false)
  draft = null
  resetFiles()
  $('mapping').showModal()
  $('mapping').scrollTop = 0
}
let importVersion = 0
let busy = false
let pendingFiles = []
function renderPending(message = '', error = false) {
  $('importReport').replaceChildren()
  const staged = Boolean(pendingFiles.length)
  $('mappingTitle').textContent = !draft || staged ? '导入数据' : '字段映射'
  $('mappingBody').hidden = !draft || staged
  document.querySelector('.importArea').hidden = !$('mappingBody').hidden
  $('fileStatus').className = error ? 'warn' : ''
  $('fileStatus').textContent = message
  $('pick').disabled = busy
  $('pickPrompt').textContent = '点击或拖拽文件至此' + (staged ? '，可继续添加' : '')
  $('fileCount').textContent = '已选择 ' + pendingFiles.length + ' 个文件'
  $('submitFiles').disabled = busy || !staged
  $('submitFiles').textContent = busy ? '读取中…' : '提交文件'
  const tags = $('pendingFiles')
  tags.replaceChildren()
  for (const file of pendingFiles) {
    const tag = add(tags, 'span', '', 'pendingFile')
    icon(add(tag, 'span'), /\.xlsx?$/i.test(file.name) ? 'sheet' : 'file')
    add(tag, 'span', file.name)
    const remove = add(tag, 'button', '×', 'quiet')
    remove.setAttribute('aria-label', '移除 ' + file.name)
    remove.disabled = busy
    remove.onclick = () => {
      pendingFiles = pendingFiles.filter((item) => item !== file)
      renderPending()
    }
  }
}
function resetFiles() {
  importVersion++
  pendingFiles = []
  busy = false
  renderPending()
}
$('mapping').addEventListener('close', () => {
  if (!$('mapping').open) {
    draft = null
    resetFiles()
  }
})
function stage(files) {
  if (busy || !files.length) return
  for (const file of files) {
    if (!pendingFiles.some((item) => item.name === file.name && item.size === file.size && item.lastModified === file.lastModified))
      pendingFiles.push(file)
  }
  renderPending()
}
$('pick').onclick = () => $('file').click()
$('file').onchange = (e) => {
  stage(e.target.files)
  e.target.value = ''
}
RetrievalFiles.bindDrop($('pick').parentElement, $('pick'), stage, () => busy)
// Outside the dialog a dropped file starts a new result import.
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault()
})
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if ($('mapping').open) {
    if (e.target.closest('.importArea'))
      stage(e.dataTransfer.files)
    else if (!busy) renderPending('请将文件拖到导入区域。', true)
    return
  }
  if (document.querySelector('dialog[open]')) return
  $('load').click()
  stage(e.dataTransfer.files)
})

function showImportReport(count, skipped) {
  if (!skipped.length) return
  const report = $('importReport')
  const summary = count ? '已读取 ' + count + ' 个数据来源' : '没有可用数据，请修改文件后重新提交'
  add(report, 'strong', summary + '，已跳过 ' + skipped.length + ' 项')
  const list = add(report, 'ul')
  for (const message of skipped) add(list, 'li', message)
}
$('submitFiles').onclick = submitFiles
async function submitFiles() {
  if (busy || $('submitFiles').disabled) return
  const version = ++importVersion
  const current = () => version === importVersion && $('mapping').open
  busy = true
  renderPending('正在本地读取文件')
  try {
    const { sources, skipped } = await RetrievalFiles.openAll(pendingFiles, $('file').accept.split(','))
    if (!current()) return
    if (!sources.length) {
      busy = false
      renderPending()
    } else openMapping(sources)
    showImportReport(sources.length, skipped)
    if (!sources.length) $('importReport').scrollIntoView({ block: 'nearest' })
  } catch (err) {
    if (!current()) return
    busy = false
    renderPending(err.message + '；保留原数据。', true)
  }
}
async function ask(text) {
  if (!text || $('send').disabled) return
  const version = generation
  const target = state
  const beforeK = state.k
  chat(text, 'user')
  $('send').disabled = true
  try {
    let args
    if (model) {
      const response = await fetch('/api/agent', {
        method: 'POST',
        headers: modelHeaders(),
        body: JSON.stringify({
          message: text,
          fields: [
            ...new Set(
              [...target.raw.slice(0, 10), ...(target.gold || []).slice(0, 10)].flatMap(Object.keys),
            ),
          ].slice(0, 100),
          k: state.k,
        }),
      })
      args = await response.json()
      if (!response.ok) throw Error(args.error || '助手请求失败')
    } else args = tool.local(text)
    if (state.k !== beforeK || generation !== version || $('mapping').open) {
      throw Error('当前数据或映射已变化，请重试。')
    }
    if (args.action === 'map') {
      if (target.sources && args.mapping) throw Error('多来源字段请在字段映射中按来源选择。')
      const result = tool.run(args, target)
      editMapping(target, result.draft, '助手已填写映射草案，请核对字段、文档身份和标注范围。确认前原评估保持不变。')
      return
    }
    execute(args)
    const info = state.summary.recall
    add($('messages'), 'small', '✓  检索质量评估 · Top ' + state.k)
    const r = args.queryId && state.rows.find((item) => item.id === args.queryId)
    const message = r
      ? '#' +
        r.id +
        ' 前 ' +
        state.k +
        ' 名命中 ' +
        r.hits +
        ' 条。' +
        (!r.truth
          ? '仅位置标注，召回率不适用。'
          : '召回率 ' +
            fmt(r.recall, 'recall') +
            '。' +
            (r.missing.length
              ? '未命中的相关文档为 ' + r.missing.slice(0, 8).join('、') + '。'
              : '全部相关文档已命中。'))
      : tool.filters[state.filter] +
        '共 ' +
        state.visible.length +
        ' 题。全量平均召回率 ' +
        fmt(info.value, 'recall') +
        '（适用 ' +
        info.n +
        ' 题）。'
    chat(message)
  } catch (e) {
    chat(e.message, 'warn')
  } finally {
    $('send').disabled = false
  }
}
$('chat').onsubmit = (e) => {
  e.preventDefault()
  ask($('prompt').value.trim())
  $('prompt').value = ''
}
$('prompt').onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault()
    $('chat').requestSubmit()
  }
}
document.querySelectorAll('.chips button').forEach((b) => (b.onclick = () => ask(b.textContent)))
demo()
