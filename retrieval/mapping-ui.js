'use strict'

const mappingUI = (() => {
  let version = 0
  let analysisMode
  const origins = {
    difference: ['模型与规则分歧', 'split'],
    supplement: ['模型补充', 'spark'],
    agreement: ['模型与规则一致', 'agree'],
    rule: ['规则匹配', 'settings'],
    memory: ['历史记忆', 'db'],
  }
  function badge(parent, origin, count) {
    const [label, symbol] = origins[origin]
    const tag = add(parent, 'span', '', 'pickTag')
    tag.dataset.origin = origin
    const glyph = add(tag, 'span')
    glyph.setAttribute('aria-hidden', 'true')
    icon(glyph, symbol)
    tag.append(label)
    if (count) add(tag, 'b', count)
  }
  function summary() {
    const status = $('recommendStatus')
    status.replaceChildren()
    const line = add(status, 'div', '', 'pickSummary')
    add(line, 'strong', analysisMode.message, analysisMode.failed ? 'pickWarning' : '')
    add(line, 'span', '已分析 ' + profile.fields.length + ' 个字段 · ' + suggestions.length + ' 项建议')
    const pending = suggestions.filter((s) => conflict(s)).length
    if (pending) add(line, 'strong', pending + ' 项待确认', 'pickWarning')
    if (!suggestions.length) return
    const counts = add(status, 'div', '', 'pickCounts')
    for (const origin of Object.keys(origins)) {
      const count = suggestions.filter((s) => s.origin === origin).length
      if (count) badge(counts, origin, count)
    }
  }
  let profile,
    suggestions = [],
    undo = []
  const edited = new Set()
  const corrected = new Set()
  const applied = new Set()
  const memory = MappingMemory
  const source = () => $('memorySource').value.trim() || draft?.mapping.identity?.system || ''
  function showMemory(state) {
    const enabled = Boolean(state?.enabled)
    $('memoryHint').textContent = !state
      ? '本地存储不可用，本次不记录纠正。'
      : enabled
        ? '成功评估后在本机记住手动纠正'
        : '已暂停映射记忆'
    $('memoryEnabled').checked = enabled
    $('memoryEnabled').disabled = !state
    $('clearMemory').disabled = !state?.records.length
    $('memoryStatus').textContent = !state
      ? '存储不可用，仍可进行字段分析。'
      : state.records.length
        ? '已保存 ' + state.records.length + ' 条纠正'
        : '暂无纠正记录'
    const root = $('memoryRows')
    root.replaceChildren()
    for (const r of state?.records || []) {
      const row = add(root, 'div', '', 'line')
      const info = add(row, 'div', '', 'memoryInfo')
      add(info, 'strong', tool.slots[r.key] + ' · ' + (r.source || '未指定来源'))
      add(info, 'div', (r.parent ? r.parent + '[].' : '') + (r.from || '留空') + ' → ' + (r.path || '留空'))
      add(info, 'small', '成功纠正 ' + r.count + ' 次 · ' + new Date(r.updated).toLocaleDateString())
      add(row, 'button', r.enabled ? '停用' : '启用').onclick = () =>
        updateMemory((s) => {
          const item = s.records.find((x) => x.id === r.id)
          if (item) item.enabled = !item.enabled
        })
      add(row, 'button', '删除').onclick = () =>
        updateMemory((s) => {
          s.records = s.records.filter((x) => x.id !== r.id)
        })
    }
  }
  async function updateMemory(change) {
    if (change) reset(true)
    try {
      const state = await memory.transact(change)
      showMemory(state)
      return state
    } catch {
      showMemory(null)
      return { enabled: false, records: [] }
    }
  }
  $('manageMemory').onclick = $('panelMemory').onclick = () => {
    $('memoryDialog').showModal()
    updateMemory()
  }
  $('memoryEnabled').onchange = (e) => {
    const enabled = e.target.checked
    updateMemory((s) => {
      s.enabled = enabled
    })
  }
  $('clearMemory').onclick = () => {
    if (confirm('清空本机的所有映射纠正记录？'))
      updateMemory((s) => {
        s.records = []
      })
  }
  updateMemory()
  function remember(mapping, importId) {
    if (!profile || !importId || !corrected.size) return
    const changes = memory.corrections(profile, suggestions, corrected, mapping, source())
    if (changes.length) updateMemory((state) => memory.merge(state, changes, importId))
  }
  const current = mappingValue
  const snapshot = () => Object.fromEntries(Object.keys(slots).map((key) => [key, current(key)]))
  function fill(values, result, judgment) {
    populateChoices({ ...draft, mapping: values })
    if (result) $('resultFormat').value = result
    if (judgment) {
      $('judgmentFormat').disabled = false
      $('judgmentFormat').value = judgment
    }
    updateFormatFields()
    notice('')
    render()
  }
  const differs = (s) => current(s.key) !== s.path
  function busy(value) {
    $('recommend').disabled = value || !draft?.raw?.length
    $('recommend').setAttribute('aria-busy', String(value))
  }
  function reset(keepEdits = false) {
    version++
    busy(false)
    suggestions = []
    undo = []
    profile = null
    corrected.clear()
    applied.clear()
    if (!keepEdits) edited.clear()
    $('recommendStatus').textContent = ''
    render()
  }
  function conflict(s) {
    if (s.warning) return s.warning
    if (
      s.key === 'chunk' &&
      (current('labels') ||
        (!current('document') && !suggestions.some((x) => x.key === 'document' && reliable(x))))
    )
      return '请先确认父文档与标注'
    if (s.key === 'labels' && current('chunk')) return '位置标注不能用于片段折叠'
    if (
      s.key === 'docs' &&
      differs(s) &&
      MappingAgent.hit.some((k) => edited.has(k) && current(k) && profile.find(k, current(k), s.id) < 0)
    )
      return '切换列表可能影响手动设置的项内字段'
    if (s.parent && s.parent !== current('docs')) {
      const docs = suggestions.find((x) => x.key === 'docs')
      if (!docs || conflict(docs) || edited.has('docs')) return '请先选择 ' + s.parent
    }
    if (
      MappingAgent.judgments.includes(s.key) &&
      MappingAgent.judgments.some(
        (k) =>
          k !== s.key && current(k) && !suggestions.some((x) => x.key === k && !x.warning && !differs(x)),
      )
    )
      return '请核对已有标注'
    if ((s.key === 'score' && current('scores')) || (s.key === 'scores' && current('score')))
      return '请核对已有分数来源'
    return ''
  }
  function reliable(s) {
    return differs(s) && !edited.has(s.key) && !conflict(s)
  }
  function render() {
    if (profile) summary()
    const root = $('picks')
    root.replaceChildren()
    for (const node of Object.values(slots)) delete node.dataset.pick
    $('pickActions').hidden = !suggestions.length
    const unmatched = Object.keys(slots).filter(
      (k) => !suggestions.some((s) => s.key === k) && (k !== 'annotationId' || profile?.paired),
    )
    $('unmatched').hidden = !profile || !unmatched.length
    $('unmatched').textContent = '未推荐（按需填写） · ' + unmatched.map((k) => tool.slots[k]).join('、')
    $('undoPick').disabled = !undo.length
    const available = suggestions.filter(reliable)
    $('acceptPicks').disabled = !available.length
    $('acceptPicks').textContent = '一键应用可靠建议' + (available.length ? ' · ' + available.length : '')
    const priority = (s) => Number(s.origin === 'difference')
    for (const s of [...suggestions].sort((a, b) => priority(b) - priority(a))) {
      const same = !differs(s)
      const warning = conflict(s)
      const state =
        same && applied.has(s.key)
          ? 'applied'
          : warning || (!same && edited.has(s.key))
            ? 'review'
            : s.source === '记忆'
              ? 'memory'
              : 'suggest'
      const row = add(root, 'div', '', 'pickRow')
      row.dataset.origin = s.origin
      row.dataset.pick = state
      slots[s.key].dataset.pick = state
      const info = add(row, 'div')
      const title = add(info, 'div', '', 'pickTitle')
      add(title, 'strong', tool.slots[s.key])
      badge(title, s.origin)
      if (warning) add(title, 'strong', '待确认', 'pickWarning')
      if (!same && edited.has(s.key)) add(title, 'strong', '已手改', 'pickWarning')
      if (s.origin === 'difference') {
        const paths = add(info, 'div', '', 'pickCompare')
        for (const [label, path] of [
          ['规则', s.rulePath],
          ['模型', s.modelPath],
        ]) {
          const entry = add(paths, 'div')
          add(entry, 'strong', label)
          add(entry, 'span', path, 'pickPath')
        }
        if (!same) add(info, 'div', '当前选择 · ' + (current(s.key) || '未选择'), 'pickReason')
      } else {
        add(info, 'div', (same ? '' : (current(s.key) || '未选择') + ' → ') + (s.path || '留空'), 'pickPath')
      }
      const hint = s.parent && current('docs') !== s.parent ? '先应用 ' + s.parent : ''
      add(info, 'div', [warning || hint, s.reason].filter(Boolean).join(' · '), 'pickReason')
      if (same) add(row, 'span', applied.has(s.key) ? '已应用' : '已匹配', 'pickState')
      else {
        const action = edited.has(s.key) ? '覆盖' : '应用'
        const btn = add(
          row,
          'button',
          s.origin === 'difference' ? (edited.has(s.key) ? '用模型建议覆盖' : '应用模型建议') : action,
        )
        btn.setAttribute('aria-label', btn.textContent + tool.slots[s.key])
        btn.disabled = Boolean(s.parent && current('docs') !== s.parent)
        btn.onclick = () => {
          if (edited.has(s.key) && !confirm('覆盖手动填写的「' + tool.slots[s.key] + '」？')) return
          apply([s])
        }
      }
    }
  }
  function apply(items) {
    const values = snapshot()
    const changes = []
    const result = $('resultFormat').value
    const judgment = $('judgmentFormat').value
    for (const s of items) {
      if (s.parent && values.docs !== s.parent) continue
      changes.push({
        key: s.key,
        value: values[s.key],
        manual: edited.has(s.key),
        corrected: corrected.has(s.key),
      })
      values[s.key] = s.path
      edited.delete(s.key)
      corrected.delete(s.key)
      applied.add(s.key)
    }
    if (!changes.length) return
    const changeResult = changes.some((x) => x.key === 'docs' || nestedSlots.includes(x.key))
    const changeJudgment = changes.some((x) => MappingAgent.judgments.includes(x.key))
    undo.push({ changes, result: changeResult ? result : null, judgment: changeJudgment ? judgment : null })
    fill(values, changeResult ? null : result, changeJudgment ? null : judgment)
  }
  $('acceptPicks').onclick = () => apply(suggestions.filter(reliable))
  $('undoPick').onclick = () => {
    const batch = undo.pop()
    if (!batch) return
    const values = snapshot()
    for (const entry of batch.changes) {
      if (!applied.has(entry.key)) continue
      values[entry.key] = entry.value
      applied.delete(entry.key)
      if (entry.manual) edited.add(entry.key)
      if (entry.corrected) corrected.add(entry.key)
    }
    fill(values, batch.result || $('resultFormat').value, batch.judgment || $('judgmentFormat').value)
  }
  $('mapping').addEventListener('input', (e) => {
    if (e.target.id === 'memorySource') return reset(true)
    if (!draft || $('mappingBody').hidden) return
    if ($('recommend').getAttribute('aria-busy') === 'true')
      $('recommendStatus').textContent = '映射已变更，请重新分析。'
    version++
    busy(false)
    const key = e.target.closest('.mappingField')?.dataset.key
    const mode = e.target.id
    const affected =
      mode === 'resultFormat'
        ? ['docs', 'scores', ...nestedSlots]
        : mode === 'judgmentFormat'
          ? MappingAgent.judgments
          : key
            ? [key]
            : []
    for (const k of affected) {
      edited.add(k)
      applied.delete(k)
      if (k === key && suggestions.some((s) => s.key === k)) corrected.add(k)
    }
    // Keep the parent list when undoing after an item was edited.
    if (key === 'docs')
      for (const k of nestedSlots) {
        applied.delete(k)
        corrected.delete(k)
      }
    if (nestedSlots.includes(key)) applied.delete('docs')
    for (const batch of undo) {
      if (mode === 'resultFormat' || key === 'docs' || nestedSlots.includes(key)) batch.result = null
      if (mode === 'judgmentFormat' || MappingAgent.judgments.includes(key)) batch.judgment = null
      batch.changes = batch.changes.filter((item) => applied.has(item.key))
    }
    undo = undo.filter((batch) => batch.changes.length)
    render()
  })
  $('mapping').addEventListener('close', () => {
    if (!$('mapping').open) reset()
  })

  async function analyze() {
    reset(true)
    const token = version
    const active = () => token === version && $('mapping').open
    busy(true)
    $('recommendStatus').textContent = '正在核对实体与字段…'
    try {
      const p = MappingAgent.profile(draft.raw, draft.gold)
      const state = await updateMemory()
      if (!active()) return
      const memories = memory.recall(state, p, source())
      let modelPicks = [],
        feedback = { message: '本次仅本地分析' }
      if (model && p.fields.length) {
        try {
          const response = await fetch('/api/agent', {
            method: 'POST',
            headers: modelHeaders(),
            body: JSON.stringify(MappingAgent.payload(p, memories)),
            signal: AbortSignal.timeout(32000),
          })
          if (!response.ok) throw Error()
          const result = await response.json()
          if (!Array.isArray(result.suggestions)) throw Error()
          modelPicks = result.suggestions
          feedback.message = modelPicks.length ? '模型已返回建议' : '模型未给出建议，使用本地分析'
        } catch {
          feedback = { message: '模型不可用，已切换到本地分析', failed: true }
        }
      }
      if (!active()) return
      profile = p
      suggestions = MappingAgent.recommend(p, modelPicks, memories)
      analysisMode = feedback
      render()
    } catch {
      if (active()) $('recommendStatus').textContent = '分析未完成，请手动核对字段。'
    } finally {
      if (active()) busy(false)
    }
  }
  $('recommend').onclick = analyze
  return { reset, remember, analyze }
})()
