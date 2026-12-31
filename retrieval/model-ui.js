'use strict'

const modelHeaders = (() => {
  const dialog = $('modelDialog')
  const form = $('modelForm')
  const base = $('modelBase')
  const key = $('modelKey')
  const keep = $('keepKey')
  const persist = $('persistModel')
  const status = $('modelStatus')
  let config
  let request = 0

  function feedback(message, state = '') {
    $('modelFeedback').textContent = message
    $('modelFeedback').className = state
  }
  function updateMode(next) {
    if (config && config.version !== next.version) generation++
    config = next
    model = next.model
    $('modelSettings').classList.toggle('connected', model)
    $('modelSettings').title = model ? '模型设置 · ' + next.name : '模型设置'
    $('mode').textContent = model ? '模型 Agent' : '本地指令'
    $('mapMode').textContent = model ? '已配置模型' : '本地规则'
    $('privacy').textContent = model
      ? '聊天发送指令、顶层字段名和 K。智能映射另发字段结构与相关纠正摘要。'
      : '所有数据在浏览器内处理'
    $('mapPrivacy').textContent = model
      ? '点击后向模型发送字段名、类型、结构特征和相关纠正摘要。原始行留在本地。'
      : '在浏览器内分析字段，仅更新草案。'
    $('uploadPrivacy').hidden = !model
  }
  function hints() {
    const same = base.value.trim().replace(/\/+$/, '') === config?.base
    const reuse = Boolean(config?.hasKey && same && !key.value)
    $('keepKeyRow').hidden = !reuse
    key.placeholder = reuse && keep.checked ? '已配置，留空沿用' : '无需鉴权时留空'
    $('persistHint').textContent = persist.checked
      ? '地址、模型名和密钥将以明文保存到本机 .local/model-settings.json。'
      : config?.saved
        ? '保存后删除本机配置文件，仅在当前服务运行期间生效。'
        : '默认仅本次服务运行期间有效，刷新页面不影响配置。'
  }
  function populate(next) {
    updateMode(next)
    status.classList.toggle('connected', model)
    status.textContent = model
      ? '当前模型 · ' +
        next.name +
        (next.override ? (next.saved ? '（本机保存）' : '（本次服务）') : '（启动配置）')
      : '当前使用本地规则，配置后可启用模型辅助。'
    base.value = next.base
    $('modelName').value = next.name
    key.value = ''
    keep.checked = next.hasKey
    persist.checked = next.saved
    $('resetModel').hidden = !next.override
    hints()
    form.hidden = false
  }
  async function load(open = false) {
    const token = ++request
    if (open) {
      setPanel(false)
      feedback('')
      status.className = ''
      status.textContent = '正在读取配置…'
      $('modelOffline').hidden = form.hidden = true
      dialog.showModal()
    }
    try {
      if (location.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(location.hostname))
        throw Error()
      const response = await fetch('/api/status', { signal: AbortSignal.timeout(5000) })
      if (!response.ok) throw Error()
      const next = await response.json()
      if (!next.version || typeof next.model !== 'boolean') throw Error()
      if (token !== request) return
      if (open && dialog.open) populate(next)
      else updateMode(next)
    } catch {
      if (token !== request) return
      updateMode({ model: false })
      status.textContent = '模型设置需要本机 Node 服务'
      $('modelOffline').hidden = false
    }
  }
  async function submit(action) {
    if ($('modelFields').disabled || (action !== 'reset' && !form.reportValidity())) return
    if (action === 'reset' && !confirm('清除页面配置并恢复启动时的模型设置？已保存的本机配置文件也会删除。'))
      return
    const token = ++request
    const input = { action, version: config.version }
    if (action !== 'reset')
      Object.assign(input, {
        base: base.value.trim(),
        name: $('modelName').value.trim(),
        key: key.value.trim(),
        keepKey: keep.checked && !$('keepKeyRow').hidden,
        persist: persist.checked,
      })
    $('modelFields').disabled = true
    feedback(action === 'test' ? '正在验证模型的字段映射工具调用…' : '正在更新设置…')
    try {
      const response = await fetch('/api/model-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(35000),
      })
      const next = await response.json()
      if (token !== request) return
      if (!response.ok) return feedback(next.error || '请检查配置后重试。', 'warn')
      if (action === 'test') return feedback('连接成功，模型已通过映射工具测试。测试不会自动保存。', 'good')
      populate(next)
      feedback(action === 'save' ? '已保存并应用。' : '已恢复启动设置。', 'good')
    } catch {
      if (token === request) feedback('无法完成操作，请检查本机服务并重新打开设置。', 'warn')
    } finally {
      if (token === request) $('modelFields').disabled = false
    }
  }
  $('modelSettings').onclick = $('panelModel').onclick = () => load(true)
  $('testModel').onclick = () => submit('test')
  $('resetModel').onclick = () => submit('reset')
  form.onsubmit = (e) => {
    e.preventDefault()
    submit('save')
  }
  form.oninput = () => {
    feedback('')
    hints()
  }
  dialog.onclose = () => {
    key.value = ''
    $('modelFields').disabled = false
  }
  load()
  return () => ({ 'Content-Type': 'application/json', 'X-Model-Version': config.version })
})()
