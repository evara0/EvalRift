const byId = id => document.getElementById(id)
const category = row => row.a[0] ? (row.b[0] ? '均通过' : '退步') : (row.b[0] ? '改善' : '均失败')
const regressions = samples.filter(row => category(row) === '退步')
const passed = key => samples.filter(row => row[key][0]).length
const retested = regressions.filter(row => row.c)
let selected = regressions[0] ?? samples[0]
let replay = false

byId('summary').textContent = '全量通过数　A ' + passed('a') + '/' + samples.length +
  '　→　B ' + passed('b') + '/' + samples.length + '　·　新增退步 ' + regressions.length + ' 条'

function render() {
  for (const button of byId('list').children) {
    button.setAttribute('aria-pressed', button.dataset.id === selected.id)
  }
  byId('label').textContent = 'CASE / ' + selected.id + '　·　' + category(selected)
  byId('question').textContent = selected.question
  byId('source').textContent = '原文　' + selected.source
  byId('answers').replaceChildren()
  for (const key of replay && selected.c ? ['a', 'b', 'c'] : ['a', 'b']) {
    const [ok, answer] = selected[key]
    const line = document.createElement('p')
    const mark = document.createElement('b')
    mark.className = ok ? 'pass' : 'fail'
    mark.textContent = key.toUpperCase() + (ok ? '　通过' : '　失败')
    line.append(mark, answer)
    byId('answers').append(line)
  }
  byId('reason').textContent = selected.reason + (replay ? (selected.c ? '　C 复核：' + selected.c[2] : '　此条未复测。') : '')
  byId('replay').textContent = replay ? '返回 A / B 对照' : '回放 ' + retested.length + ' 条复测　→'
  byId('result').textContent = replay ? 'C 局部通过 ' + retested.filter(x => x.c[0]).length + '/' +
    retested.length + '，其余 ' + (samples.length - retested.length) + ' 条未复测，无法推断全量表现。' : ''
}

for (const row of samples) {
  const button = document.createElement('button')
  button.dataset.id = row.id
  button.className = category(row) === '退步' ? 'fail' : ''
  button.textContent = '#' + row.id + '　' + category(row)
  button.onclick = () => { selected = row; render() }
  byId('list').append(button)
}
byId('replay').onclick = () => {
  replay = !replay
  if (replay) selected = retested.find(row => !row.c[0]) ?? retested[0] ?? selected
  render()
}
render()
