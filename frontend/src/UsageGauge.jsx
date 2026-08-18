import React, { useMemo } from 'react'

/* ============================================================
   UsageGauge — 一个会话的"用量读数 + 会话指标"。
   轻量量化卡，把这位伙伴这次会话的关键数字一目了然读出来：
     - 会话指标带：工具调用 · LLM 调用 · 事件 · 错误 · 已进行时长
     - Token 读数（in / out / cache read / cache write）
     - 单次耗时读数（avg / p99）
   "工具调用"按执行类动作事件界定：
     READ/WRITE/RUN/TEST 计入工具调用；ERROR 单独计错误；
     纯思维/状态（THINKING/WAITING/MESSAGE/SUCCESS/START）不属工具调用。
   ============================================================ */

// 千分位：12345 -> '12,345'
const fmt = (n) => (n == null ? '·' : Math.round(n).toLocaleString('en-US'))

// 耗时秒：1.234 -> '1.23s'；不足 1s 显示毫秒 ms
export function fmtDur(sec) {
  if (sec == null) return '—'
  if (sec < 1) return `${Math.round(sec * 1000)}ms`
  return `${sec.toFixed(2)}s`
}

// 从一次会话的调用明细聚合出：token 求和 + 单次耗时 avg/p99
export function usageStats(calls = []) {
  let input = 0, output = 0, cacheRead = 0, cacheWrite = 0
  const durs = []
  for (const c of calls) {
    input += c.input_tokens || 0
    output += c.output_tokens || 0
    cacheRead += c.cache_read_input_tokens || 0
    cacheWrite += c.cache_creation_input_tokens || 0
    if (c.duration_ms > 0) durs.push(c.duration_ms / 1000)
  }
  durs.sort((a, b) => a - b)
  let avg = null, p99 = null
  if (durs.length) {
    avg = durs.reduce((a, b) => a + b, 0) / durs.length
    p99 = durs[Math.min(durs.length - 1, Math.max(0, Math.round(durs.length * 0.99) - 1))]
  }
  return {
    calls: calls.length,
    input, output, cacheRead, cacheWrite,
    avg, p99,
  }
}

// 执行类动作事件计为"工具调用"；ERROR 单独统计
const TOOL_TYPES = new Set(['READING', 'WRITING', 'RUNNING', 'TESTING'])

export function sessionStats(events = [], calls = []) {
  let toolCalls = 0, errors = 0
  for (const ev of events) {
    if (TOOL_TYPES.has(ev.type)) toolCalls += 1
    else if (ev.type === 'ERROR') errors += 1
  }
  return {
    toolCalls,
    errors,
    eventCount: events.length,
    llmCalls: calls.length,
  }
}

// 会话时长：优先用 end_time - start_time；running 则用 now - start_time
function sessionDur(session) {
  if (!session?.start_time) return null
  const start = new Date(session.start_time).getTime()
  if (Number.isNaN(start)) return null
  const end = session.end_time ? new Date(session.end_time).getTime() : Date.now()
  if (Number.isNaN(end)) return null
  return Math.max(0, (end - start) / 1000) // seconds
}

function Metric({ icon, label, value }) {
  return (
    <div className="gauge__metric">
      <span className="gauge__metric-icon" aria-hidden="true">{icon}</span>
      <span className="gauge__metric-body">
        <span className="gauge__metric-label">{label}</span>
        <span className="gauge__metric-value">{value}</span>
      </span>
    </div>
  )
}

function Readout({ label, value, unit, accent }) {
  return (
    <div className={`gauge__ro gauge__ro--${accent}`}>
      <span className="gauge__ro-label">{label}</span>
      <span className="gauge__ro-value">{value}<em>{unit}</em></span>
    </div>
  )
}

export default function UsageGauge({ calls = [], events = [], session = null, live = false }) {
  const stats = useMemo(() => usageStats(calls), [calls])
  const sess = useMemo(() => sessionStats(events, calls), [events, calls])
  const idle = stats.calls === 0 && sess.eventCount === 0
  const dur = session ? sessionDur(session) : null

  return (
    <div className={`gauge gauge--${idle ? 'idle' : 'on'} ${live ? 'gauge--live' : ''}`}>
      <div className="gauge__cap">
        <span className="gauge__name">会话指标</span>
        <span className="gauge__rec">
          <span className="led-dot is-on" />
          {live ? '实时计量' : '回放'}
        </span>
      </div>

      <div className="gauge__metrics">
        <Metric icon="🔧" label="工具调用" value={fmt(sess.toolCalls)} />
        <Metric icon="✨" label="LLM 调用" value={fmt(sess.llmCalls)} />
        <Metric icon="⏱" label="已进行" value={dur != null ? fmtDur(dur) : '—'} />
      </div>

      <div className="gauge__divider" />

      <div className="gauge__llm">
        <span className="gauge__llm-label">LLM · 用量与耗时</span>
        <div className="gauge__ro-grid">
          <Readout label="in" value={fmt(stats.input)} accent="blue" />
          <Readout label="out" value={fmt(stats.output)} accent="amber" />
          <Readout label="cache 读" value={fmt(stats.cacheRead)} accent="green" />
          <Readout label="cache 写" value={fmt(stats.cacheWrite)} accent="muted" />
          <Readout label="平均耗时" value={fmtDur(stats.avg)} accent="green" />
          <Readout label="P99 耗时" value={fmtDur(stats.p99)} accent="coral" />
        </div>
      </div>
    </div>
  )
}
