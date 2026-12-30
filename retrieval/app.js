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
const slots = {}
for (const [key, title] of Object.entries(tool.slots)) {
  const extra = ['chunk', 'document', 'score', 'scores'].includes(key)
  const input = add(add($(extra ? 'more' : 'fields'), 'label', title), 'input')
  input.id = 'field-' + key
  input.setAttribute('list', 'paths')
  input.placeholder = key === 'query' ? '必填' : '按需填写'
  slots[key] = input
}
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
    add(title, 'small', '#' + r.id)
    add(title, 'span', r.question || '无问题文本')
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
$('demo').onclick = () => {
  $('mapping').close()
  demo()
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

function notice(msg, error = false) {
  $('preview').textContent = msg
  $('preview').className = error ? 'warn' : 'good'
}
function formMapping() {
  const identity = JSON.parse($('identity').value.trim() || '{}')
  return {
    ...Object.fromEntries(Object.entries(slots).map(([key, input]) => [key, input.value.trim()])),
    identity,
    scope: $('scope').value,
    kind: $('kind').value,
  }
}
function mappingSummary() {
  const names = {
    query: '问题 ID',
    docs: '检索结果',
    grades: '分级标注',
    binary: '相关文档',
    labels: '位置等级',
    document: '文档 ID',
    chunk: '片段 ID',
    score: '分数',
    scores: '分数数组',
    annotationId: '标注问题 ID',
  }
  const summary = $('detected')
  summary.replaceChildren()
  for (const [key, label] of Object.entries(names)) {
    const path = slots[key].value.trim()
    if (path) add(add(summary, 'span', label + ' '), 'strong', path)
  }
  if (!summary.childElementCount) summary.textContent = '请展开字段映射，指定问题和检索结果。'
}
function openDraft(input, showFields = true) {
  const picking = !input
  $('mapping').classList.toggle('picking', picking)
  $('mappingTitle').textContent = picking ? '导入数据' : '核对数据与映射'
  $('pickText').textContent = picking ? '选择检索结果或拖入文件' : '更换文件'
  for (const id of ['configuration', 'actions', 'pickGold']) $(id).hidden = picking
  $('clearGold').hidden = !input?.gold
  if (picking) {
    setPanel(false)
    draft = null
    notice('')
    $('mapping').showModal()
    $('pick').focus()
    return
  }
  setPanel(false)
  $('basic').open = showFields
  $('rawPreview').open = false
  $('mapAgent').open = false
  draft = input
  const m = input.mapping
  for (const [key, node] of Object.entries(slots)) node.value = m[key] || ''
  $('scope').value = m.scope || 'unknown'
  $('kind').value = m.kind || 'other'
  $('identity').value = m.identity ? JSON.stringify(m.identity, null, 2) : ''
  $('suggestion').value = ''
  $('rawExample').textContent = JSON.stringify(
    [input.raw[0], ...(input.gold ? [input.gold[0]] : [])],
    null,
    2,
  ).slice(0, 3500)
  $('advanced').open = showFields && Boolean(m.chunk || m.document || m.identity?.documents)
  mappingSummary()
  $('draftName').textContent =
    input.name + (input.gold ? ' + ' + input.goldName : '') + ' · ' + input.raw.length + ' 条结果'
  $('paths').replaceChildren()
  for (const name of columns(draft)) add($('paths'), 'option').value = name
  notice('')
  if (!$('mapping').open) $('mapping').showModal()
  $('mapping').scrollTop = 0
}
function columns(src) {
  const rows = src.raw
  const docs = src.mapping.docs
  const items = rows.slice(0, 10).flatMap((r) => (Array.isArray(r[docs]) ? r[docs].slice(0, 3) : []))
  return [
    ...new Set([...Retrieval.fields(rows), ...Retrieval.fields(src.gold || []), ...Retrieval.fields(items)]),
  ].slice(0, 100)
}
function prepare(input) {
  const mapping = Retrieval.suggest(input.raw, input.gold)
  const ready = mapping.query && mapping.docs && (mapping.grades || mapping.binary || mapping.labels)
  openDraft({ ...input, mapping }, !ready)
}
$('edit').onclick = () => openDraft({ ...state })
$('load').onclick = () => openDraft(null)
$('pick').onclick = () => $('file').click()
$('pickGold').onclick = () => $('goldFile').click()
$('clearGold').onclick = () => prepare({ raw: draft.raw, name: draft.name })
$('nested').onclick = () =>
  openDraft({
    name: '片段检索 · 合成示例',
    raw: [
      {
        id: '012',
        question: '退款多久能到账？',
        hits: ['x', 'x', 'y', 'z'].map((document_id, i) => ({ chunk_id: 'C' + (i + 1), document_id })),
        qrels: { D1: 1, D2: 2, D3: 0 },
      },
    ],
    mapping: {
      query: 'id',
      text: 'question',
      docs: 'hits',
      document: 'document_id',
      chunk: 'chunk_id',
      grades: 'qrels',
      identity: { documents: { x: 'D1', y: 'D3', z: 'D2' } },
      scope: 'complete',
    },
  })
$('pick').ondragover = (e) => {
  e.preventDefault()
  $('pick').classList.add('dragging')
}
$('pick').ondragleave = () => $('pick').classList.remove('dragging')
$('pick').ondrop = (e) => {
  e.preventDefault()
  $('pick').classList.remove('dragging')
  if (e.dataTransfer.files.length !== 1) return notice('请一次拖入一份检索结果。', true)
  $('file').files = e.dataTransfer.files
  $('file').dispatchEvent(new Event('change'))
}
for (const name of ['file', 'goldFile'])
  $(name).onchange = async (e) => {
    const file = e.target.files[0]
    e.target.value = ''
    if (!file) return
    const current = draft
    try {
      if (file.size > 5 * 1024 * 1024) throw Error('每份文件上限为 5 MiB')
      const rows = Retrieval.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()),
        file.name,
      )
      if (!$('mapping').open || draft !== current) return
      if (name === 'file') prepare({ raw: rows, name: file.name })
      else prepare({ ...draft, gold: rows, goldName: file.name })
    } catch (err) {
      if (!$('mapping').open || draft !== current) return
      notice(file.name + ' 读取失败，保留原数据。' + err.message, true)
    }
  }
$('mapping').oninput = () => {
  notice('')
  mappingSummary()
}
function inspect(apply) {
  try {
    const mapping = formMapping()
    const data = Retrieval.adapt(draft.raw, mapping, draft.gold, crypto.randomUUID())
    const r = data[0]
    notice(
      '通过 ' +
        data.length +
        ' 题。首题 #' +
        r.id +
        ' 按原位合并后为 ' +
        (r.docs
          .slice(0, 10)
          .map((d, i) => (d ?? '位置') + ' [' + r.ranks[i].join('/') + ']')
          .join('、') || '空结果'),
    )
    if (apply) {
      commit({ name: draft.name, raw: draft.raw, gold: draft.gold, goldName: draft.goldName, mapping }, data)
      $('mapping').close()
    }
  } catch (e) {
    if ($('scope').value !== 'complete' && (slots.grades.value || slots.binary.value)) {
      $('scope').focus()
      $('scope').scrollIntoView({ block: 'center' })
    } else {
      $('basic').open = true
    }
    notice(e.message, true)
  }
}
$('previewBtn').onclick = () => inspect(false)
$('apply').onclick = () => inspect(true)

async function ask(text, inDialog = false) {
  if (!text || $('send').disabled) return
  const version = generation
  const target = inDialog ? draft : state
  const snapshot = inDialog ? JSON.stringify(formSnapshot()) : ''
  const beforeK = state.k
  if (!inDialog) chat(text, 'user')
  $('send').disabled = $('advise').disabled = true
  try {
    let args
    if (model) {
      const response = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
    if (
      state.k !== beforeK ||
      generation !== version ||
      inDialog !== $('mapping').open ||
      (inDialog && (target !== draft || snapshot !== JSON.stringify(formSnapshot())))
    ) {
      throw Error('当前数据或映射已变化，请重试。')
    }
    if (args.action === 'map') {
      const current = inDialog ? formMapping() : target.mapping
      const result = tool.run(args, { ...target, mapping: current })
      openDraft({ ...target, mapping: result.draft })
      notice('助手已填写映射草案，请核对字段、文档身份和标注范围。确认前原评估保持不变。')
      return
    }
    if (inDialog) throw Error('请先确认字段映射，再执行评估。')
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
    if (inDialog) notice(e.message, true)
    else chat(e.message, 'warn')
  } finally {
    $('send').disabled = $('advise').disabled = false
  }
}
function formSnapshot() {
  return [...$('mapping').querySelectorAll('input,select,textarea')].map((el) => el.value)
}
$('advise').onclick = () => ask($('suggestion').value.trim() || '建议映射', true)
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
if (location.protocol === 'http:')
  fetch('/api/status')
    .then((r) => r.json())
    .then((status) => {
      if (!status.model) return
      model = true
      $('mode').textContent = '模型 Agent'
      $('privacy').textContent = '模型仅接收指令、字段名和 K，原始记录留在浏览器。'
      $('suggestion').placeholder = '映射指令将连同字段名和 K 发给模型'
    })
    .catch(() => {})
