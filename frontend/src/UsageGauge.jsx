import React, { useMemo } from 'react'

/* ============================================================
   UsageGauge — 一个会话的"LLM 用量读数"。
   轻量的量化卡片：把这位伙伴这次会话调用了多少 token、花了多久
   一目了然地读出来。
     - Token 读数（in / out / cache read / cache write）
     - 单次耗时读数（avg / p99）
   transcript 拿不到首字符响应时长(TTFT)，故不呈现。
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

function Readout({ label, value, unit, accent }) {
  return (
    <div className={`gauge__ro gauge__ro--${accent}`}>
      <span className="gauge__ro-label">{label}</span>
      <span className="gauge__ro-value">{value}<em>{unit}</em></span>
    </div>
  )
}

export default function UsageGauge({ calls = [], live = false }) {
  const stats = useMemo(() => usageStats(calls), [calls])
  const idle = stats.calls === 0

  return (
    <div className={`gauge gauge--${idle ? 'idle' : 'on'} ${live ? 'gauge--live' : ''}`}>
      <div className="gauge__cap">
        <span className="gauge__name">LLM · 用量</span>
        <span className="gauge__rec">
          <span className="led-dot is-on" />
          {live ? '实时计量' : '回放'}
        </span>
      </div>

      <div className="gauge__tokens">
        <Readout label="in" value={fmt(stats.input)} accent="blue" />
        <Readout label="out" value={fmt(stats.output)} accent="amber" />
        <Readout label="cache·读" value={fmt(stats.cacheRead)} accent="green" />
        <Readout label="cache·写" value={fmt(stats.cacheWrite)} accent="muted" />
      </div>

      <div className="gauge__divider" />

      <div className="gauge__timing">
        <span className="gauge__calls">{fmt(stats.calls)}<em>次调用</em></span>
        <Readout label="单次 avg" value={fmtDur(stats.avg)} accent="green" />
        <Readout label="单次 p99" value={fmtDur(stats.p99)} accent="coral" />
      </div>
    </div>
  )
}
