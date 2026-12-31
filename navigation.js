'use strict'

// Shared by the offline page and the local server. Only register public, working pages.
;(() => {
  const pages = [
    {
      id: 'retrieval',
      group: '评估工具',
      title: '检索质量评估',
      assets: [
        'app.js',
        'metrics.js',
        'adapter.js',
        'files.js',
        'vendor/excel.js',
        'vendor/parquet.js',
        'tool.js',
        'mapping-agent.js',
        'mapping-memory.js',
        'mapping-ui.js',
        'model-ui.js',
        'style.css',
      ],
      sections: [
        { id: 'overview', title: '指标概览' },
        { id: 'questions', title: '问题明细' },
      ],
    },
  ]
  if (typeof module !== 'undefined') {
    module.exports = pages
    return
  }

  const nav = document.querySelector('[data-navigation]')
  const current = pages.find((page) => page.id === nav.dataset.navigation)
  const root = new URL('.', document.currentScript.src)
  nav.innerHTML = `
  <button type="button" id="openDirectory" aria-controls="directory" aria-expanded="false" aria-label="功能目录" title="功能目录">
<svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
<rect x="2" y="2" width="6" height="6" rx="1.5"/><rect x="12" y="2" width="6" height="6" rx="1.5"/>
<rect x="2" y="12" width="6" height="6" rx="1.5"/><rect x="12" y="12" width="6" height="6" rx="1.5"/></svg>
<span>功能目录</span>
<svg class="caret" width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>
<div id="directory" hidden></div>
<div class="page-links"></div>
  `
  const trigger = nav.querySelector('button')
  const menu = nav.querySelector('#directory')
  const tabs = nav.querySelector('.page-links')

  function link(parent, title, href) {
    const a = document.createElement('a')
    a.textContent = title
    a.href = href
    parent.append(a)
    return a
  }
  for (const group of new Set(pages.map((page) => page.group))) {
    const label = document.createElement('strong')
    label.textContent = group
    menu.append(label)
    for (const page of pages.filter((page) => page.group === group)) {
      const active = page === current
      const href = active ? '#' + (current.sections?.[0]?.id ?? '') : new URL(page.id + '/index.html', root)
      const entry = link(menu, page.title, href)
      if (active) entry.setAttribute('aria-current', 'page')
    }
  }
  const locations = document.createElement('div')
  locations.className = 'mobile-links'
  const heading = document.createElement('strong')
  heading.textContent = '本页导航'
  locations.append(heading)
  menu.append(locations)
  if (!current.sections?.length) {
    locations.hidden = true
    tabs.hidden = true
  }
  for (const section of current.sections || []) {
    for (const container of [tabs, locations]) link(container, section.title, '#' + section.id)
  }

  function toggle(open) {
    menu.hidden = !open
    trigger.setAttribute('aria-expanded', String(open))
  }
  trigger.onclick = () => toggle(menu.hidden)
  trigger.onkeydown = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      toggle(true)
      menu.querySelector('a').focus()
    }
  }
  nav.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !menu.hidden) {
      toggle(false)
      trigger.focus()
    }
  })
  nav.addEventListener('click', (event) => {
    const a = event.target.closest('a')
    if (!a) return
    toggle(false)
    if (a.getAttribute('href').startsWith('#')) {
      document.getElementById(a.hash.slice(1))?.focus({ preventScroll: true })
    }
  })
  for (const event of ['pointerdown', 'focusin']) {
    document.addEventListener(event, (e) => {
      if (!menu.hidden && !nav.contains(e.target)) toggle(false)
    })
  }

  if (!current.sections?.length) return
  const links = nav.querySelectorAll('.page-links a,.mobile-links a')
  function highlight() {
    const active = current.sections.find((s) => '#' + s.id === location.hash) || current.sections[0]
    for (const a of links) {
      if (a.hash === '#' + active.id) a.setAttribute('aria-current', 'location')
      else a.removeAttribute('aria-current')
    }
  }
  window.addEventListener('hashchange', highlight)
  highlight()
})()
