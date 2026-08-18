import React, { useEffect, useMemo, useRef, useState } from 'react'
import { formatTime, formatDateTime } from './eventMeta.js'
import UsageGauge from './UsageGauge.jsx'
import Workcell from './Workcell.jsx'
import { useDemo } from './demoEngine.js'

const API = '/api'
// 静态演示开关：Pages 构建时由 Vite define 注入 __DEMO__=true。
// true = 浏览器内模拟引擎（假数据），false = 实时后端。
const DEMO = typeof __DEMO__ !== 'undefined' ? __DEMO__ : false
const wsHost = () => {
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${window.location.host}`
}

const THEME_KEY = 'cc-timeline-theme'
// 明暗主题：记住用户选择，否则跟随系统偏好，兜底 dark。
function initialTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'dark' || saved === 'light') return saved
  } catch { /* ignore */ }
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: light)').matches) {
    return 'light'
  }
  return 'dark'
}
function useTheme() {
  const [theme, setTheme] = React.useState(initialTheme)
  React.useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem(THEME_KEY, theme) } catch { /* ignore */ }
  }, [theme])
  const toggle = React.useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), [])
  return [theme, toggle]
}

// ============================================================
//  SessionPage — 一个会话的整屏页（会话头 + 用量 + 各 agent 的 Workcell）。
//  每次只渲染一个会话；running 会话由 ws 实时推进。
// ============================================================
function SessionPage({ sessionId, session, agents, events, usageCalls, live }) {
  const eventsByAgent = useMemo(() => {
    const map = {}
    for (const ev of events) (map[ev.agent_id] = map[ev.agent_id] || []).push(ev)
    return map
  }, [events])

  const title = session?.prompt || (session ? session.project_path.split('/').pop() : 'Running session')

  return (
    <section className={`session ${live ? 'session--live' : ''}`}>
      <header className="session__bar">
        <span className={`led-dot ${live ? 'is-on' : ''}`} />
        <div className="session__id">
          <span className="session__title">{title}</span>
          <span className="session__path">{session?.project_path || sessionId}</span>
        </div>
        {session?.start_time && (
          <span className="session__start" title={`对话开始于 ${session.start_time}`}>
            <i />{formatDateTime(session.start_time)}
          </span>
        )}
      </header>
      <UsageGauge calls={usageCalls} events={events} session={session} live={live} />
      {agents.length === 0 ? (
        <div className="track track--empty">还没有动作 · 正在安静守候</div>
      ) : (
        agents.map((agent) => (
          <Workcell
            key={agent.id}
            agent={agent}
            events={eventsByAgent[agent.id] || []}
          />
        ))
      )}
    </section>
  )
}

// ============================================================
//  Sidebar picker — 进行中 / 历史会话列表，点选中哪一个显示哪一个。
// ============================================================
function SessionPicker({ sessions, selId, onSelect }) {
  const running = sessions.filter((s) => s.status === 'running')
  const history = sessions.filter((s) => s.status !== 'running')
  return (
    <div>
      {running.length > 0 && (
        <div className="rail__section">
          <div className="rail__section-head">
            <span className="led-dot is-on" />
            <span className="eyebrow">进行中</span>
          </div>
          {running.map((s) => (
            <button
              key={s.id}
              onClick={() => onSelect(s.id)}
              className={`rail__item ${selId === s.id ? 'is-active' : ''}`}
            >
              <span className="led-dot is-on" />
              <span className="rail__item-main">
                <span className="rail__item-title">{s.prompt || s.project_path.split('/').pop()}</span>
                <span className="rail__item-sub">{s.event_count} events · live</span>
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="rail__section">
        <div className="rail__section-head">
          <span className="led-dot" />
          <span className="eyebrow">历史</span>
        </div>
        {history.length === 0 && <div className="term__empty" style={{ color: 'var(--muted)' }}>暂无历史会话</div>}
        <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
          {history.map((s) => (
            <button
              key={s.id}
              onClick={() => onSelect(s.id)}
              className={`rail__item ${selId === s.id ? 'is-active' : ''}`}
            >
              <span className="led-dot" />
              <span className="rail__item-main">
                <span className="rail__item-title">{s.prompt || s.project_path.split('/').pop()}</span>
                <span className="rail__item-sub">
                  {formatTime(s.start_time)} · {s.event_count} events · {s.status}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

// ============================================================
//  Boot intro — a short typed terminal log on first load
// ============================================================
const BOOT_LINES = [
  { text: 'cc-live/observatory v0.1', ok: false },
  { text: 'attaching hooks → ', ok: true },
  { text: 'listening on /tmp/cclive.sock', ok: false },
  { text: 'transcript watcher ● online', ok: false },
  { text: 'frontend · ws · live', ok: true },
]

function Boot({ done, onDone }) {
  useEffect(() => {
    if (done) return
    const t = setTimeout(onDone, 2100)
    return () => clearTimeout(t)
  }, [done, onDone])

  useEffect(() => {
    document.body.setAttribute('data-booting', done ? '0' : '1')
    return () => document.body.removeAttribute('data-booting')
  }, [done])

  return (
    <div className={`boot ${done ? 'is-done' : ''}`} onClick={() => !done && onDone()}>
      <div className="boot__log">
        {BOOT_LINES.map((l, i) => (
          <div key={i} className="boot__line" style={{ '--line-i': i }}>
            {l.ok ? <span className="boot__ok">✓ </span> : <span>› </span>}
            <b>{l.text}</b>
            {i === BOOT_LINES.length - 1 && <span className="cursor" />}
          </div>
        ))}
        <div className="boot__hint">任意键继续 · click to enter</div>
      </div>
    </div>
  )
}

// ============================================================
//  App — 左侧选会话，右侧整屏显示当前选中的那个会话。
// ============================================================
export default function App() {
  const demo = useDemo(DEMO)
  // useDemo 返回 liveMap/history，转成按会话 id 可查的 byId（供 sel 取整条 timeline）
  const demoById = useMemo(() => {
    const m = {}
    for (const k of Object.keys(demo.liveMap)) m[k] = demo.liveMap[k]
    for (const k of Object.keys(demo.history)) m[k] = demo.history[k]
    return m
  }, [demo])
  const [theme, toggleTheme] = useTheme()
  const [sessionsState, setSessions] = useState([])
  const [selId, setSelId] = useState(null)
  const [singleState, setSingle] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [connected, setConnected] = useState(false)
  const [bootDone, setBootDone] = useState(false)
  const wsRef = useRef(null)

  // 过滤掉演示会话（/demo/ 开头），不在侧栏与主区出现。
  const isDemoSession = (s) => !!s?.project_path && s.project_path.startsWith('/demo/')
  const allSessions = DEMO ? demo.sessions : sessionsState
  const sessions = useMemo(() => allSessions.filter((s) => !isDemoSession(s)), [allSessions])

  // 当前选中会话的数据：DEMO 直接取模拟数据；实时模式取 /timeline 返回 + ws 实时更新。
  const sel = selId == null
    ? null
    : (DEMO ? demoById[selId] || null : singleState)

  const runningCount = sessions.filter((s) => s.status === 'running').length

  const refreshSessions = () => {
    if (DEMO) return
    fetch(`${API}/sessions`).then((r) => r.json()).then(setSessions).catch(() => {})
  }
  useEffect(() => { if (DEMO) return; refreshSessions() }, [])

  // 首次进入：自动选中第一个进行中的会话（否则第一份历史）。
  useEffect(() => {
    if (selId != null || sessions.length === 0) return
    const first = sessions.find((s) => s.status === 'running') || sessions[0]
    setSelId(first.id)
  }, [selId, sessions])

  // 选中会话：拉 timeline + 打开该会话的 ws 实时推送。
  useEffect(() => {
    if (DEMO) return
    if (selId == null) { setSingle(null); setConnected(false); return }
    setLoading(true); setError(null)
    fetch(`${API}/session/${selId}/timeline`)
      .then((r) => {
        if (r.status === 404) throw Object.assign(new Error('not found'), { notFound: true })
        if (!r.ok) throw new Error('timeline load failed')
        return r.json()
      })
      .then(setSingle)
      .catch((e) => (e.notFound ? setSelId(null) : setError(e.message)))
      .finally(() => setLoading(false))

    const wsProto = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${wsProto}://${window.location.host}/ws/session/${selId}`)
    wsRef.current = ws
    ws.onopen = () => setConnected(true)
    ws.onclose = () => setConnected(false)
    ws.onerror = () => setConnected(false)
    ws.onmessage = (msg) => {
      let p; try { p = JSON.parse(msg.data) } catch { return }
      if (p.type === 'event') {
        setSingle((prev) => {
          if (!prev) return prev
          if (prev.events.some((e) => e.id === p.data.id)) return prev
          return { ...prev, events: [...prev.events, p.data] }
        })
      }
      if (p.type === 'llm_call') {
        setSingle((prev) => {
          if (!prev) return prev
          const calls = prev.usage_calls || []
          if (calls.some((c) => c.id === p.data.id)) return prev
          return { ...prev, usage_calls: [...calls, p.data] }
        })
      }
      if (p.type === 'session_end') {
        setSingle((prev) => (prev ? { ...prev, session: { ...prev.session, status: 'completed' } } : prev))
        refreshSessions()
      }
    }
    return () => { ws.close(); if (wsRef.current === ws) wsRef.current = null }
  }, [selId])

  const bottomRef = useRef(null)
  useEffect(() => {
    // 已完成会话：事件加载完自动滚到底；进行中会话保持自由浏览不打扰。
    if (sel?.session?.status !== 'completed') return
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [sel?.events?.length]) // eslint-disable-line

  const selSession = sel?.session || null
  const selIsLive = selSession?.status === 'running'
  const selTitle =
    selSession?.prompt ||
    (selSession ? selSession.project_path.split('/').pop() : '选择一个会话')

  // any key / pointer skips the boot intro
  useEffect(() => {
    if (bootDone) return
    const skip = () => setBootDone(true)
    window.addEventListener('keydown', skip)
    return () => window.removeEventListener('keydown', skip)
  }, [bootDone])

  return (
    <div className="h-full flex">
      <Boot done={bootDone} onDone={() => setBootDone(true)} />
      <div className="app-bg" />

      <aside className="w-72 border-r border-[var(--hairline)] bg-white/40 backdrop-blur-sm rail hidden md:flex">
        <div>
          <div className="rail__brand">
            <span>cc</span>
            <span className="accent">live</span>
            <span>·timeline</span>
          </div>
          <span className="eyebrow">agent observability layer</span>
        </div>
        <SessionPicker sessions={sessions} selId={selId} onSelect={setSelId} />
        <div className="rail__footer">
          <button
            type="button"
            className="theme-toggle"
            onClick={toggleTheme}
            aria-label="切换明暗主题"
            title={`切换主题（当前 ${theme === 'dark' ? '暗色' : '明亮'}）`}
          >
            <span className="theme-toggle__icon" aria-hidden="true">
              {theme === 'dark' ? '☀️' : '🌙'}
            </span>
            <span>{theme === 'dark' ? '明亮模式' : '暗色模式'}</span>
          </button>
        </div>
      </aside>

      <main className="flex-1 overflow-y-auto min-w-0">
        <header className="topbar">
          <div className="md:hidden display" style={{ fontSize: '1.3rem' }}>cc·live</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="topbar__title">{selSession ? selTitle : '选择一个会话'}</div>
            {selSession?.project_path && (
              <div className="topbar__path">{selSession.project_path}</div>
            )}
          </div>
          <StatusBadge connected={DEMO || connected} live={selIsLive} runningCount={runningCount} demo={DEMO} />
        </header>

        <div className="p-5">
          {error && (
            <div className="mb-5 text-sm text-[#a8431f] bg-[rgba(217,119,87,0.12)] border border-[rgba(217,119,87,0.4)] rounded-xl px-4 py-3">
              {error}
            </div>
          )}

          {loading && !sel && (
            <div className="term__empty" style={{ color: 'var(--muted)' }}>loading timeline…</div>
          )}

          {sel == null && !loading ? (
            <div className="emptystate">
              <div className="display" style={{ fontSize: '3.2rem', lineHeight: 1 }}>🧭</div>
              <div style={{ marginTop: '0.6rem', fontSize: '0.9rem' }}>从左侧选择一个会话</div>
              <div style={{ marginTop: '0.3rem', fontSize: '0.78rem', color: 'var(--muted)' }}>
                进行中 / 历史的会话都以整屏呈现
              </div>
            </div>
          ) : (
            sel && (
              <SessionPage
                sessionId={selId}
                session={sel.session}
                agents={sel.agents || []}
                events={sel.events || []}
                usageCalls={sel.usage_calls || []}
                live={selIsLive}
              />
            )
          )}
          <div ref={bottomRef} />
        </div>
      </main>
    </div>
  )
}

function StatusBadge({ connected, live, runningCount, demo }) {
  const liveOn = live && runningCount > 0
  if (demo) {
    return (
      <div className="flex items-center gap-2">
        <span className="statuschip">
          <span className="led-dot is-coral" />
          demo · 模拟数据
        </span>
        <span className="statuschip" style={{ color: liveOn ? 'var(--green)' : 'var(--muted)' }}>
          <span className={`led-dot ${liveOn ? 'is-on' : ''}`} />
          {liveOn ? `${runningCount} live` : 'idle'}
        </span>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-2">
      <span className="statuschip">
        <span className={`led-dot ${liveOn ? 'is-on' : ''}`} />
        {live ? (liveOn ? `${runningCount} running` : 'idle') : 'completed'}
      </span>
      <span className="statuschip" style={{ color: connected ? 'var(--green)' : 'var(--muted)' }}>
        <span className={`led-dot ${connected ? 'is-on' : ''}`} />
        {connected ? '● live' : '○ offline'}
      </span>
    </div>
  )
}
