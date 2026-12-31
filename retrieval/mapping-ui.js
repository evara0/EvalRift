'use strict'

;(() => {
  function showMemory(state) {
    const enabled = Boolean(state?.enabled)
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
    try {
      const state = await MappingMemory.transact(change)
      showMemory(state)
      return state
    } catch {
      showMemory(null)
      return { enabled: false, records: [] }
    }
  }
  $('panelMemory').onclick = () => {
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
})()
