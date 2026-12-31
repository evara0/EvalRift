'use strict'

const MappingMemory = (() => {
  // Store one bounded history per origin. A read/write transaction serializes edits across tabs.
  let connection
  function open() {
    if (!connection)
      connection = new Promise((resolve, reject) => {
        const request = indexedDB.open('evalrift-mapping', 1)
        request.onupgradeneeded = () => request.result.createObjectStore('history')
        request.onblocked = request.onerror = () => reject(Error('无法打开映射记忆'))
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close()
            connection = null
          }
          resolve(request.result)
        }
      })
    return connection
  }
  async function transact(change) {
    const db = await open()
    return new Promise((resolve, reject) => {
      const tx = db.transaction('history', change ? 'readwrite' : 'readonly')
      const store = tx.objectStore('history')
      const read = store.get('settings')
      let state
      read.onsuccess = () => {
        state = read.result || { enabled: true, records: [] }
        if (change) {
          change(state)
          store.put(state, 'settings')
        }
      }
      tx.oncomplete = () => resolve(state)
      tx.onabort = () => reject(Error('本地记忆不可用'))
    })
  }
  function similar(a, b) {
    const [version, paired, shape] = JSON.parse(a)
    const [v, p, other] = JSON.parse(b)
    if (version !== v || paired !== p) return false
    const set = new Set(shape.map((f) => JSON.stringify(f)))
    return (
      other.filter((f) => set.has(JSON.stringify(f))).length >= 0.8 * Math.max(shape.length, other.length)
    )
  }
  function recall(state, p, source) {
    if (!state.enabled) return []
    const matches = []
    for (const row of state.records) {
      if (!row.enabled || row.source !== source) continue
      const exact = row.signature === p.signature
      if (!exact && !(source && similar(row.signature, p.signature))) continue
      const parent = row.parent ? p.find('docs', row.parent) : undefined
      const previous = p.find(row.key, row.from, parent)
      const field = row.path ? p.find(row.key, row.path, parent) : previous
      if (field < 0 || p.fields[field].kind !== row.kind) continue
      matches.push({
        key: row.key,
        field,
        previous,
        omit: !row.path,
        count: row.count,
        exact,
        trusted: Boolean(source && exact),
      })
    }
    matches.sort((a, b) => Number(b.exact) - Number(a.exact) || b.count - a.count)
    const selected = matches.filter((x) => x.exact || !matches.some((y) => y.key === x.key && y.exact))
    for (const x of selected)
      if (selected.some((y) => y.key === x.key && (y.field !== x.field || y.omit !== x.omit)))
        x.trusted = false
    return selected
  }
  function corrections(p, suggestions, edited, final, source) {
    const changes = []
    for (const s of suggestions) {
      const path = final[s.key]
      if (
        !edited.has(s.key) ||
        typeof path !== 'string' ||
        path === s.path ||
        (s.parent && s.parent !== final.docs)
      )
        continue
      const field = p.find(s.key, path || s.path, p.find('docs', final.docs))
      if (field < 0) continue
      const f = p.fields[field]
      if (path && (!f.complete || (s.key === 'text' && f.kind !== 'string'))) continue
      changes.push({
        key: s.key,
        source,
        signature: p.signature,
        parent: s.parent,
        from: s.path,
        path,
        kind: f.kind,
      })
    }
    return changes
  }
  function merge(state, changes, importId) {
    if (!state.enabled) return
    for (const change of changes) {
      const group = state.records.filter(
        (r) =>
          r.signature === change.signature &&
          r.key === change.key &&
          r.source === change.source &&
          r.parent === change.parent,
      )
      if (group.some((r) => r.importId === importId)) continue
      const old = group.find((r) => r.path === change.path)
      if (old && !old.enabled) continue
      const now = Date.now()
      const row = old || { id: crypto.randomUUID(), enabled: true, count: 0, created: now }
      Object.assign(row, change, { updated: now, count: row.count + 1, importId })
      state.records = [row, ...state.records.filter((r) => r !== row)].slice(0, 200)
    }
  }
  return { transact, recall, corrections, merge }
})()
if (typeof module !== 'undefined') module.exports = MappingMemory
