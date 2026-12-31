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
const slots = {}
const nestedSlots = ['document', 'chunk', 'score']
const multipleSlots = ['docs', 'scores', 'grades', 'binary', 'labels']
const entityFields = {
  queryFields: { query: '问题 ID', text: '问题文本' },
  resultFields: {
    docs: '文档 ID 列表',
    document: '项内文档 ID',
    chunk: '项内片段 ID',
    score: '项内分数',
    scores: '检索分数列表',
  },
  judgmentFields: {
    annotationId: '标注问题 ID',
    grades: '文档等级映射',
    binary: '相关文档 ID',
    labels: '位置等级',
  },
}
for (const [entity, fields] of Object.entries(entityFields)) {
  for (const [key, title] of Object.entries(fields)) {
    const group = add($(entity), 'div', '', 'mappingField')
    group.dataset.key = key
    add(group, 'label', title).htmlFor = 'field-' + key
    slots[key] = group
  }
}
function mappingValue(key) {
  return Array.from(slots[key].querySelectorAll('select'), (node) => node.value)
    .filter(Boolean)
    .join(',')
}
function setChoices(key, fields, selected) {
  const group = slots[key]
  const title = tool.slots[key]
  group.replaceChildren(group.firstChild)
  group.hidden = !fields.length && nestedSlots.includes(key)
  const choices = fields.filter((name) => name && !name.includes(','))
  function append(value) {
    const row = add(group, 'div', '', 'mappingChoice')
    const select = add(row, 'select')
    const first = !group.querySelector('select[id]')
    if (first) select.id = 'field-' + key
    else select.setAttribute('aria-label', title + '追加列')
    select.add(new Option(first && key === 'query' ? '请选择' : '未选择', ''))
    for (const name of choices) select.add(new Option(name, name))
    select.value = choices.includes(value) ? value : ''
    if (key === 'docs') select.onchange = () => refreshItems()
    if (key === 'score') select.onchange = updateFormatFields
    if (multipleSlots.includes(key) && choices.length > 1) {
      const button = add(row, 'button', first ? '+' : '−', 'quiet')
      button.title = (first ? '追加列 · ' : '移除列 · ') + title
      button.setAttribute('aria-label', button.title)
      button.onclick = () => {
        if (first) append('').focus()
        else {
          row.remove()
          group.dispatchEvent(new Event('input', { bubbles: true }))
          if (key === 'docs') refreshItems()
          notice('')
        }
      }
    }
    return select
  }
  for (const value of (selected || '').split(',')) append(value.trim())
}
function updateFormatFields() {
  const mode = $('resultFormat').value
  const positions = mode === 'positions'
  const columns = mode === 'columns'
  const items = mode === 'items'
  slots.docs.hidden = positions
  slots.docs.firstChild.textContent = columns ? '文档列（按排名追加）' : items ? '命中项数组' : '文档 ID 列表'
  for (const [i, row] of [...slots.docs.querySelectorAll('.mappingChoice')].entries()) {
    row.hidden = !columns && i > 0
    const button = row.querySelector('button')
    if (button) button.hidden = !columns
  }
  for (const key of nestedSlots) slots[key].hidden = !items
  slots.scores.hidden = positions || (items && Boolean(mappingValue('score')))
  const judgment = $('judgmentFormat')
  if (positions && !judgment.disabled) {
    judgment.dataset.previous = judgment.value
    judgment.value = 'labels'
  } else if (!positions && judgment.disabled) {
    judgment.value = judgment.dataset.previous
  }
  judgment.disabled = positions
  for (const key of ['grades', 'binary', 'labels'])
    slots[key].hidden = judgment.value !== 'mixed' && judgment.value !== key
}
function refreshItems(mapping) {
  const docs = mappingValue('docs')
  const fields = Retrieval.itemFields(draft.raw, docs.split(',')[0])
  for (const key of nestedSlots)
    setChoices(key, fields, mapping ? mapping[key] : Retrieval.match(fields, key))
  const mode = Retrieval.formats(mapping || { docs }, fields.length > 0)
  if (mapping) {
    $('judgmentFormat').disabled = false
    $('judgmentFormat').value = mode.judgment
  }
  if (mapping || $('resultFormat').value !== 'columns') $('resultFormat').value = mode.result
  updateFormatFields()
}
$('resultFormat').onchange = updateFormatFields
$('judgmentFormat').onchange = updateFormatFields
function populateChoices(input) {
  const results = Retrieval.fields(input.raw)
  const gold = input.gold ? Retrieval.fields(input.gold) : results
  for (const key of Object.keys(slots)) {
    if (nestedSlots.includes(key)) continue
    const fields =
      key === 'text'
        ? [...new Set([...results, ...gold])]
        : ['grades', 'binary', 'labels', 'annotationId'].includes(key)
          ? gold
          : results
    setChoices(key, fields, input.mapping[key])
  }
  slots.annotationId.hidden = !input.gold
  refreshItems(input.mapping)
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

function notice(msg, error = false) {
  $('preview').textContent = msg
  $('preview').className = error ? 'warn' : 'good'
}
function formMapping() {
  const values = {
    ...draft.mapping,
    ...Object.fromEntries(Object.keys(slots).map((key) => [key, mappingValue(key)])),
  }
  const mode = $('resultFormat').value
  if (mode !== 'columns') values.docs = $('field-docs').value
  const mapping = Retrieval.activeMapping(values, mode, $('judgmentFormat').value)
  if (!mapping.query) throw Error('请选择问题 ID')
  if (mode !== 'positions' && !mapping.docs) throw Error('请选择检索结果字段')
  if (mode === 'items' && !mapping.document) throw Error('请选择命中项中的文档 ID')
  if (draft.gold && !mapping.annotationId) throw Error('请选择标注问题 ID')
  if (!mapping.grades && !mapping.binary && !mapping.labels) throw Error('请选择相关性标注字段')
  return mapping
}
function openDraft(input) {
  setPanel(false)
  $('basic').open = true
  $('rawPreview').open = false
  draft = input
  $('memorySource').value = input.memorySource || ''
  mappingUI.reset()
  resetFiles()
  populateChoices(input)
  $('rawExample').textContent = JSON.stringify(
    [input.raw[0], ...(input.gold ? [input.gold[0]] : [])],
    null,
    2,
  ).slice(0, 3500)
  $('draftName').textContent =
    input.name + (input.gold ? ' + ' + input.goldName : '') + ' · ' + input.raw.length + ' 条结果'
  notice('')
  if (!$('mapping').open) $('mapping').showModal()
  $('mapping').scrollTop = 0
}
function prepare(input) {
  openDraft({ ...input, importId: crypto.randomUUID(), mapping: Retrieval.suggest(input.raw, input.gold) })
}
$('edit').onclick = () => openDraft({ ...state })
$('load').onclick = () => {
  setPanel(false)
  draft = null
  mappingUI.reset()
  resetFiles()
  $('mapping').showModal()
  $('mapping').scrollTop = 0
}
function useSource(result, gold, goldOnly) {
  if (goldOnly) prepare({ ...draft, gold: result.rows, goldName: result.name })
  else
    prepare({
      raw: result.rows,
      name: result.name,
      imported: true,
      workbookId: result.workbookId,
      gold: gold?.rows,
      goldName: gold?.name,
    })
}

function sameSheet(source, target) {
  return source?.workbookId && source.workbookId === target.workbookId && source.name === target.name
}

function chooseSheets(book, filename, goldOnly, target) {
  const allowSecond = !goldOnly && !pending.goldFile
  let selection
  const picker = $('sheetPicker')
  const main = $('mainSheet')
  const second = $('secondSheet')
  $('bookName').textContent = filename + ' · ' + book.sheets.length + ' 张表，仅导入所选工作表'
  $('sheetRole').textContent = goldOnly ? '标注表' : '检索结果表'
  $('optionalGold').hidden = !allowSecond
  main.replaceChildren(new Option('请选择工作表', ''))
  second.replaceChildren(new Option('使用同行标注或稍后关联文件', ''))
  for (const sheet of book.sheets) {
    main.add(new Option(sheet, sheet))
    if (allowSecond) second.add(new Option(sheet, sheet))
  }
  function preview(select, target, hint) {
    target.className = ''
    target.textContent = hint
    if (!select.value) return
    try {
      const source = book.select(select.value)
      const keys = Retrieval.fields(source.rows.slice(0, 30))
      target.textContent =
        source.rows.length + ' 条 · ' + keys.slice(0, 6).join('、') + (keys.length > 6 ? '…' : '')
      return source
    } catch (err) {
      target.textContent = err.message
      target.className = 'warn'
    }
  }
  function refresh() {
    if (second.value === main.value) second.value = ''
    for (const option of second.options) option.disabled = Boolean(main.value && option.value === main.value)
    const result = preview(main, $('sheetPreview'), '选择后可预览列名')
    if (goldOnly && sameSheet(result, target)) {
      $('sheetPreview').textContent = '请另选标注表，当前表已用作检索结果'
      $('sheetPreview').className = 'warn'
      $('useSheets').disabled = true
      return
    }
    const gold = preview(second, $('goldPreview'), '独立标注按问题 ID 配对，行序可以不同')
    $('useSheets').disabled = !result || Boolean(second.value && !gold)
    $('useSheets').onclick = () => {
      selection = { source: result, gold }
      picker.close()
    }
  }
  main.onchange = second.onchange = refresh
  return new Promise((resolve) => {
    picker.onclose = () => {
      resolve(selection)
      main.onchange = second.onchange = $('useSheets').onclick = null
    }
    refresh()
    picker.showModal()
  })
}

let importVersion = 0
let busy = false
const pending = { file: null, goldFile: null }
const zones = [
  ['file', 'pick', 'removeFile'],
  ['goldFile', 'pickGold', 'removeGoldFile'],
]
function renderPending(message = '', error = false) {
  const staged = Boolean(pending.file || pending.goldFile)
  const needsResult = !draft && !pending.file
  $('mappingTitle').textContent = !draft || staged ? '导入数据' : '数据与字段映射'
  $('mappingBody').hidden = !draft || staged
  document.querySelector('.importArea').hidden = !$('mappingBody').hidden
  $('fileStatus').className = error ? 'warn' : ''
  $('fileStatus').textContent =
    message ||
    (pending.goldFile && !pending.file
      ? needsResult
        ? '请同时选择检索结果文件'
        : '将关联到当前结果 · ' + draft.name
      : '')
  for (const [key, button, remove] of zones) {
    const file = pending[key]
    const loaded = key === 'file' ? draft?.imported && draft.name : !pending.file && draft?.goldName
    const name = file?.name || loaded || ''
    $(button).disabled = busy
    $(button).classList.toggle('filled', Boolean(name))
    $(remove).hidden = !file || busy
    $(key + 'Hint').textContent = name
    $(key + 'State').textContent = file
      ? (busy ? '读取中' : '已选择 · 待提交') + ' · ' + Math.max(1, Math.ceil(file.size / 1024)) + ' KB'
      : loaded
        ? '已读取 · 点击或拖入替换'
        : '拖拽到此处或点击选择'
    $(button).title = name
  }
  $('submitFiles').disabled = busy || !staged || needsResult
  $('smartUpload').disabled = $('submitFiles').disabled || error
  $('submitFiles').textContent = busy ? '读取中…' : '提交文件'
}
function resetFiles() {
  importVersion++
  pending.file = pending.goldFile = null
  busy = false
  renderPending()
}
$('mapping').addEventListener('close', () => {
  if (!$('mapping').open) resetFiles()
})
function stage(key, files) {
  if (busy || !files.length) return
  if (files.length !== 1) return renderPending('每个区域只能放一份文件，请分别拖入结果和标注。', true)
  const file = files[0]
  if (file.size > 5 * 1024 * 1024) return renderPending('每份文件上限为 5 MiB', true)
  if (
    !$(key)
      .accept.split(',')
      .some((ext) => file.name.toLowerCase().endsWith(ext))
  )
    return renderPending('暂不支持该文件格式，请重新选择。', true)
  pending[key] = file
  renderPending()
}
for (const [key, button, remove] of zones) {
  const zone = $(button)
  zone.onclick = () => $(key).click()
  $(key).onchange = (e) => {
    stage(key, e.target.files)
    e.target.value = ''
  }
  $(remove).onclick = () => {
    pending[key] = null
    renderPending()
  }
  const area = zone.parentElement
  area.ondragover = (e) => {
    if (!busy && e.dataTransfer.types.includes('Files')) zone.classList.add('dragging')
  }
  area.ondragleave = () => zone.classList.remove('dragging')
  area.ondrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    zone.classList.remove('dragging')
    stage(key, e.dataTransfer.files)
  }
}
// Outside the dialog a dropped file starts a new result import.
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault()
})
document.addEventListener('drop', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return
  e.preventDefault()
  if ($('mapping').open && !$('sheetPicker').open) {
    if (!pending.file && !pending.goldFile && e.target.closest('.importArea'))
      stage('file', e.dataTransfer.files)
    else if (!busy) renderPending('请将文件拖到「选择检索结果」或「关联标注文件」区域。', true)
    return
  }
  if (document.querySelector('dialog[open]')) return
  $('load').click()
  stage('file', e.dataTransfer.files)
})

$('submitFiles').onclick = () => submitFiles(false)
$('smartUpload').onclick = () => submitFiles(true)
async function submitFiles(smart) {
  if (busy || $('submitFiles').disabled) return
  const version = ++importVersion
  const current = () => version === importVersion && $('mapping').open
  busy = true
  let result = draft
  let gold
  let filename
  try {
    for (const [key] of zones) {
      const file = pending[key]
      if (!file) continue
      filename = file.name
      renderPending('正在本地读取 ' + filename)
      const source = await RetrievalFiles.open(file)
      if (!current()) return
      const goldOnly = key === 'goldFile'
      const selected = source.sheets ? await chooseSheets(source, filename, goldOnly, result) : { source }
      if (!current()) return
      if (!selected) {
        busy = false
        return renderPending()
      }
      if (goldOnly) {
        if (sameSheet(selected.source, result)) throw Error('当前工作表已用作检索结果，请另选标注表')
        gold = selected.source
      } else {
        result = selected.source
        gold = selected.gold
      }
    }
    useSource(pending.file ? result : gold, gold, !pending.file)
    if (smart) mappingUI.analyze()
  } catch (err) {
    if (!current()) return
    busy = false
    renderPending(filename + ' 读取失败，保留原数据。' + err.message, true)
  }
}
$('mapping').oninput = () => notice('')
$('apply').onclick = () => {
  try {
    const mapping = formMapping()
    if (
      mapping.identity?.documents &&
      !window.confirm('确认使用文档 ID 映射？\n' + JSON.stringify(mapping.identity.documents))
    )
      return
    mapping.scope = mapping.grades || mapping.binary ? 'complete' : 'unknown'
    const data = Retrieval.adapt(draft.raw, mapping, draft.gold, crypto.randomUUID())
    const { name, raw, imported, workbookId, gold, goldName, importId } = draft
    const memorySource = $('memorySource').value.trim()
    commit({ name, raw, imported, workbookId, gold, goldName, mapping, importId, memorySource }, data)
    mappingUI.remember(mapping, importId)
    $('mapping').close()
  } catch (e) {
    $('basic').open = true
    notice(e.message, true)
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
      const result = tool.run(args, target)
      openDraft({ ...target, mapping: result.draft })
      notice('助手已填写映射草案，请核对字段、文档身份和标注范围。确认前原评估保持不变。')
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
