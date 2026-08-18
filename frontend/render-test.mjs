import { createServer } from 'vite'
import { renderToStaticMarkup } from 'react-dom/server'
import React from 'react'

const server = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
try {
  const { default: Workcell } = await server.ssrLoadModule('/src/Workcell.jsx')
  const now = Date.now()
  const mk = (type, title, i) => ({ id:i, agent_id:'claude', type, title, detail:'d', timestamp: new Date(now-i*1000).toISOString() })
  const agent = { id:'claude', name:'Claude', type:'coding', emoji:'👩‍💻' }
  const cases = [
    ['THINKING','pose-think','prop__dot'],
    ['READING','pose-read','prop__page'],
    ['WRITING','pose-write','prop__code'],
    ['RUNNING','pose-run','prop__log'],
    ['TESTING','pose-test','prop__flask'],
    ['WAITING','pose-wait','prop__idle'],
    ['SUCCESS','pose-done',null],
    ['ERROR','pose-error',null],
  ]
  let ok = true
  for (const [type, poseCls, propCls] of cases) {
    const html = renderToStaticMarkup(React.createElement(Workcell,{agent,events:[mk(type,'动作',1)],contextTitle:'x'}))
    const hasPose = html.includes(poseCls)
    const hasProp = propCls ? html.includes(propCls) : true
    const pass = hasPose && hasProp
    if(!pass) ok=false
    console.log(pass?'✓':'✗', type, '->', poseCls, propCls?`+${propCls}`:'')
  }
  // 折叠 ×N（相邻同类型合并为 ×N）
  const ev2 = [mk('RUNNING','b',1),mk('TESTING','p',2),mk('TESTING','p',3),mk('TESTING','p',4)]
  const html2 = renderToStaticMarkup(React.createElement(Workcell,{agent,events:ev2,contextTitle:'x'}))
  const collapseOk = /tnode__count[^>]*>×3</.test(html2) && /tnode--active/.test(html2)
  if(!collapseOk) ok=false
  console.log(collapseOk?'✓':'✗', 'track 折叠 ×3 + active 节点')

  // UsageGauge — 用量仪表
  const { default: UsageGauge } = await server.ssrLoadModule('/src/UsageGauge.jsx')
  const mkCall = (i, inp, out, durMs) => ({
    id:i, session_id:'s', agent_id:'claude', timestamp:new Date(now-i*1000).toISOString(),
    model:'claude-5', input_tokens:inp, output_tokens:out,
    cache_read_input_tokens:10, cache_creation_input_tokens:2, duration_ms:durMs,
  })
  const calls = [
    mkCall(1, 12000, 300, 2300),   // 2.30s
    mkCall(2, 5000, 150, 6100),    // 6.10s
    mkCall(3, 7000, 120, 900),     // 900ms -> 900ms
  ]
  const gHtml = renderToStaticMarkup(React.createElement(UsageGauge, { calls, live:true }))
  const gChecks = [
    ['千分位 token in', gHtml.includes('24,000')],        // 12000+5000+7000
    ['cache·读 30', gHtml.includes('30')],
    ['avg = 3.10s', gHtml.includes('3.10s')],              // (2.3+6.1+0.9)/3
    ['p99 = 6.10s (3样本取最大)', gHtml.includes('6.10s')],
    ['次调用 ×3', /3<em>次调用/.test(gHtml)],
    ['gauge 面板', gHtml.includes('gauge--live')],
  ]
  for (const [label, pass] of gChecks) { if(!pass) ok=false; console.log(pass?'✓':'✗', 'gauge · '+label) }

  console.log(ok?'ALL CHECKS PASS':'SOME CHECK FAILED')
} finally { await server.close() }
