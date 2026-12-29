'use strict'
// Offline design fixtures mirror contracts/retrieval/examples.json. Only internal values enter these views.
const $ = id => document.getElementById(id)
const titles = ['核对来源','字段映射','文档匹配','评估结果']
const gold = {query_id:'012',question:'退款多久能到账？',qrels:{D1:1,D2:2,D3:0}}
const flat = {case_id:'012',question:gold.question,retrieved_doc_ids:['D1','D3','D2'],qrels:gold.qrels}
const records = ['x','x','y','z'].map((d,i)=>({segment:{id:'s'+(i+1),document_id:d},distance:(i+1)/10}))
const nested = {request:{case:'012'},data:{records}}
const names = {D1:'退款流程',D2:'到账时限',D3:'退款条件'}
const expected = {x:'D1',y:'D3',z:'D2'}
let step, split, k, mapping, links, scope
const options = (values,current)=>values.map(v=>'<option value="'+v+'" '+(v===current?'selected':'')+'>'+(v||'未指定')+'</option>').join('')
const table = (cols,rows)=>'<div class="scroll"><table><thead><tr>'+cols.map(c=>'<th>'+c+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(cell=>'<td>'+cell+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
const pane = (title,caption,body)=>'<section><div class="head"><h2>'+title+'</h2><small class="push">'+caption+'</small></div><div class="pad">'+body+'</div></section>'
const note = s=>'<div class="notice">'+s+'</div>'
const json = obj=>'<pre>'+JSON.stringify(obj,null,2)+'</pre>'
const grid = (a,b)=>'<div class="grid">'+a+b+'</div>'
const pickK = ()=>'<label>截断位置　<select id="top">'+options([1,3,5],k)+'</select></label>'
function reset(){
  split = $('source').value==='nested'
  step=0
  k=3
  scope='complete'
  links={x:'D1',y:'D3',z:''}
  mapping=split ? {query:'request.case',items:'data.records',doc:'segment.document_id',chunk:'segment.id',score:'distance',annotation:'query_id',grades:'qrels'} : {query:'case_id',items:'retrieved_doc_ids',grades:'qrels'}
  render()
}
function field(obj,path){
  return path ? path.split('.').reduce((v,key)=>v?.[key],obj) : undefined
}
function inspect(){
  const raw=split?nested:flat
  const query=field(raw,mapping.query)
  const items=field(raw,mapping.items)
  const key=split?field(gold,mapping.annotation):query
  const grades=field(split?gold:flat,mapping.grades)
  if(!query || query!==key || query!=='012') return {error:'问题 ID 无法配对。请核对两侧的问题编号。'}
  if(!Array.isArray(items)) return {error:'结果列表必须指向数组。'}
  if(grades!==gold.qrels) return {error:'相关性标注需要文档 ID 与等级的对应表。'}
  const hits=items.map((item,i)=>({rank:i+1,doc:split?field(item,mapping.doc):item,
    chunk:split?field(item,mapping.chunk):null,score:split?field(item,mapping.score):null}))
  if(split && hits.some(h=>!Object.hasOwn(expected,h.doc))) return {error:'文档 ID 未在对照表中找到。请检查是否误选了片段 ID。'}
  if(split && hits.some(h=>!h.chunk || h.chunk===h.doc)) return {error:'片段 ID 应使用 segment.id。'}
  return {hits,grades,query}
}
function sources(){
  const left=pane(split?'人工标注':'同行数据',split?'gold.jsonl · 1 题':'evalai.jsonl · 1 题',
    json(split?gold:flat)+'<p class="muted">知识库 kb@7　·　文档级标注　·　等级 ≥ 1 为相关</p>'+
    '<label>标注覆盖范围　<select id="scope"><option value="complete">已标全相关文档</option><option value="partial">部分标注或不确定</option></select></label>')
  const right=pane(split?'检索结果':'标准文档',split?'response.json · 4 个片段':'与标注使用相同 ID',
    split?'<div class="pair"><span>请求编号　<code>012</code></span><small>按返回顺序排名</small></div>'+
    table(['排名','片段 ID','父文档 ID','距离 ↓'],records.map((r,i)=>[i+1,r.segment.id,r.segment.document_id,r.distance]))+
    '<details><summary>查看原始 JSON</summary>'+json(nested)+'</details>':
    table(['排名','标准 ID','文档','相关等级'],flat.retrieved_doc_ids.map((d,i)=>[i+1,d,names[d],gold.qrels[d]])))
  return grid(left,right)+note(split?'标注按文档给出，检索返回片段。请先配对问题，再核对片段所属的文档。':'同一行包含检索排名与标注。可以直接按文档 ID 核对。')
}
function fields(state){
  function row(label,key,choices,obj){
    const value=field(obj,mapping[key])
    const preview=Array.isArray(value)?value.length+' 项':value && typeof value==='object'?Object.keys(value).length+' 个键':value??'—'
    return '<label class="row"><span>'+label+'</span><select data-key="'+key+'">'+options(['',...choices],mapping[key])+'</select><code>'+preview+'</code></label>'
  }
  const inputs=split?
    row('标注问题 ID','annotation',['query_id','question'],gold)+row('标注等级','grades',['qrels','question'],gold)+
    row('检索问题 ID','query',['request.case','request'],nested)+row('结果列表','items',['data.records','data'],nested)+
    '<p class="muted">以下路径相对单条检索结果</p>'+
    row('文档 ID','doc',['segment.document_id','segment.id'],records[0])+
    row('片段 ID','chunk',['segment.id','segment.document_id'],records[0])+
    row('距离（可选）','score',['distance'],records[0]):
    row('问题 ID','query',['case_id','question'],flat)+row('文档顺序','items',['retrieved_doc_ids','qrels'],flat)+row('标注等级','grades',['qrels','question'],flat)
  const preview=state.error?'<p class="warn">'+state.error+'</p>':
    '<h2>#'+state.query+'　'+gold.question+'</h2>'+table(['排名','文档 ID','片段 ID','距离'],state.hits.map(h=>[h.rank,h.doc,h.chunk??'—',h.score??'—']))+
    note('标注等级　D1 = 1　·　D2 = 2　·　D3 = 0')+'<p class="muted">以数组顺序为准。'+(split && mapping.score?'距离只作参考，不参与判分。':'')+'</p>'
  return grid(pane('来源字段','右侧为首条取值',inputs),pane('映射预览',state.error?'待修正':'问题配对 1 / 1',preview+'<details><summary>查看来源记录</summary>'+json(split?nested:flat)+'</details>'))
}
function project(state){
  const groups=new Map()
  for(const h of state.hits){
    const d=split?links[h.doc]:h.doc
    if(!d || split && d!==expected[h.doc]) continue
    if(!groups.has(d)) groups.set(d,[])
    groups.get(d).push(h)
  }
  return [...groups].map(([id,hits],i)=>({id,hits,rank:i+1}))
}
function ranks(state,blocked){
  const rows=project(state)
  return table(['文档排名','标准文档','原始排名','等级'],rows.map(d=>[
    blocked?'—':d.rank>k?d.rank+' · K 外':d.rank,
    '<code>'+d.id+'</code>　'+names[d.id],d.hits.map(h=>'<span class="segment">'+h.rank+'</span>').join(''),state.grades[d.id]]))
}
function matches(state,blocked){
  const entries=split?Object.keys(expected):flat.retrieved_doc_ids
  const rows=entries.map(key=>{
    const target=split?expected[key]:key
    const input=split?'<select aria-label="文档 '+key+'" data-source="'+key+'">'+options(['',...Object.keys(names)],links[key])+'</select>':target
    const status=!split || links[key]===target?'<span class="good">一致</span>':'<span class="warn">'+(links[key]?'冲突':'待确认')+'</span>'
    return [key,names[target],input,status]
  })
  return grid(pane('文档身份核对',split?'对照表 ids@1':'同一 ID 空间',
    table(['来源 ID','来源文件','标准 ID','状态'],rows)+
    (split?note('对照表记录　x → D1、y → D3、z → D2。'+(blocked?'请核对未匹配的文档。':'已全部匹配。')):'')+
    '<details><summary>查看标准文档清单</summary>'+table(['ID','文件'],Object.entries(names))+'</details>'),
    pane('文档排名预览',pickK(),ranks(state,blocked)+
    (blocked?'<p class="warn">只展示已确认的文档。全部匹配后生成排名。</p>':note(state.hits.length+' 条结果 → '+project(state).length+' 份文档。按首次出现顺序取前 '+k+' 份。'))+
    (split?'<p class="muted">片段 s1、s2 都来自 x，合并后只占一个文档排名。文档标注不用于判断单个片段。</p>':'')))
}
function result(state){
  const rows=project(state)
  const input={id:state.query,question:gold.question,retrieved_doc_ids:rows.map(r=>r.id),qrels:state.grades}
  const score=evaluate(parseDataset(JSON.stringify(input))[0],k)
  const metrics=[['命中率',score.hit],['精确率',score.precision],['召回率',score.recall],['MRR',score.rr],['nDCG',score.ndcg]]
  const stats=metrics.map(([title,v],i)=>'<div><small>'+title+'@'+k+'</small><strong>'+
    (v===null?'—':i<3?(100*v).toFixed(1)+'%':v.toFixed(3))+'</strong></div>').join('')
  return '<div class="pair"><h2>#012　'+gold.question+'</h2>'+pickK()+'</div><div class="metrics">'+stats+'</div>'+
    grid(pane('计分依据','1 题 · 文档级',ranks(state,false)+note(score.missing.length?'前 '+k+' 名未覆盖　'+score.missing.join('、'):'已覆盖所有标注相关文档。')+
    (score.ndcg===null?'<p>返回不足 '+k+' 份文档，nDCG 不参与统计。精确率分母仍为 '+k+'。</p>':'<p class="muted">相关等级最高的 D2 排在第 3。调整 K 可查看排名对分数的影响。</p>')),
    pane('追溯原始排名',split?'nested · kb@7':'flat · kb@7',
      table(['原始排名','片段','来源文档','标准文档','计分位置'],state.hits.map(h=>{
        const d=rows.find(r=>r.hits.includes(h))
        return [h.rank,h.chunk??'—',h.doc,d.id,d.hits[0]===h?'第 '+d.rank+' 名':'并入第 '+d.rank+' 名']
      }))+'<details><summary>查看计算输入</summary>'+json(input)+'</details>'))+
    '<a id="download" hidden download="projected.jsonl" href="data:application/octet-stream;charset=utf-8,'+encodeURIComponent(JSON.stringify(input)+'\n')+'"></a>'
}
function render(focus){
  const state=inspect()
  const issues=split?Object.keys(expected).filter(d=>links[d]!==expected[d]):[]
  const stop=scope!=='complete'?0:state.error?1:issues.length?2:3
  step=Math.min(step,stop)
  document.querySelector('nav').innerHTML=titles.map((t,i)=>'<button data-step="'+i+'" '+(i===step?'aria-current="step"':'')+(i>stop?' disabled':'')+'><b>0'+(i+1)+'</b>'+t+'</button>').join('')
  const blocked=step===stop && stop<3
  $('back').disabled=step===0
  $('next').disabled=blocked
  $('next').textContent=['配置字段 →','核对文档 →','计算指标 →','下载计算输入'][step]
  $('message').className=blocked?'warn':'muted'
  $('message').textContent=blocked?['请先确认完整标注。部分标注不能直接视为全部相关文档。',state.error,issues.length+' 项文档映射需要确认，未计分。'][step]:
    ['当前为内置示例，可切换两种来源。','已配对 1 个问题，原始排名保持不变。','按文档评估，先合并再取 Top K。','计算输入可导入现有检索评估页。'][step]
  document.querySelector('main').innerHTML=[sources,fields,matches,result][step](state,blocked)
  if($('scope')) $('scope').value=scope
  if(focus) document.querySelector(focus)?.focus({preventScroll:true})
}
function go(index){
  step=index
  render('nav [aria-current]')
  window.scrollTo(0,0)
}
document.querySelector('nav').onclick=e=>{
  const item=e.target.closest('button')
  if(item && !item.disabled) go(Number(item.dataset.step))
}
document.querySelector('main').onchange=e=>{
  const {id,value,dataset}=e.target
  let selector='#'+id
  if(id==='scope') scope=value
  if(id==='top') k=Number(value)
  if(dataset.key){
    mapping[dataset.key]=value
    selector='[data-key="'+dataset.key+'"]'
  }
  if(dataset.source){
    links[dataset.source]=value
    selector='[data-source="'+dataset.source+'"]'
  }
  render(selector)
}
$('source').onchange=reset
$('reset').onclick=reset
$('back').onclick=()=>go(step-1)
$('next').onclick=()=>step===3?$('download').click():go(step+1)
reset()
