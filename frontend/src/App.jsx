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

// ============================================================
//  Session workcell — the "machine shop" card on the floor
//  一个 session = 一位在线工作的光心伙伴；每个 agent 一个 Workcell。
// ============================================================
function LiveSessionBlock({ sessionId, session, agents, events, usageCalls }) {
  const eventsByAgent = useMemo(() => {
    const map = {}
    for (const ev of events) (map[ev.agent_id] = map[ev.agent_id] || []).push(ev)
    return map
  }, [events])

  const title = session?.prompt || (session ? session.project_path.split('/').pop() : 'Running session')
  const isLive = session?.status === 'running'

  return (
    <section className={`session ${isLive ? 'session--live' : ''}`}>
      <header className="session__bar">
        <span className={`led-dot ${isLive ? 'is-on' : ''}`} />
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
      <UsageGauge calls={usageCalls} live={isLive} />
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
//  Sidebar picker
// ============================================================
function SessionPicker({ view, sessions, onLive, onSelect }) {
  const running = sessions.filter((s) => s.status === 'running')
  const history = sessions.filter((s) => s.status !== 'running')
  return (
    <div>
      <div className="rail__section">
        <button
          onClick={onLive}
          className={`rail__item ${view === 'live' ? 'is-active' : ''}`}
        >
          <span className={`led-dot ${running.length ? 'is-on' : ''}`} />
          <span className="rail__item-main">
            <span className="rail__item-title">Live · 全部进行中</span>
            <span className="rail__item-sub">{running.length} active session{running.length === 1 ? '' : 's'}</span>
          </span>
        </button>
      </div>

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
              className={`rail__item ${view !== 'live' && view === s.id ? 'is-active' : ''}`}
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
//  App
// ============================================================
export default function App() {
  const demo = useDemo(DEMO)
  const [sessionsState, setSessions] = useState([])
  const [view, setView] = useState('live')
  const [singleState, setSingle] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [connected, setConnected] = useState(false)
  const [liveMapState, setLiveMap] = useState({})
  const [bootDone, setBootDone] = useState(false)
  const wsRefs = useRef(new Map())

  // 演示模式：数据来自浏览器内 mock 引擎；否则走实时后端。
  const sessions = DEMO ? demo.sessions : sessionsState
  const liveMap = DEMO ? demo.liveMap : liveMapState
  const single = DEMO ? (view !== 'live' ? demo.history[view] || null : null) : singleState

  // 演示会话（project_path 以 /demo/ 开头）排到最后，避免挡在真实会话前面。
  // 用稳定排序，保持同 rank 内的原始顺序不变。
  const isDemoSession = (s) => !!s?.project_path && s.project_path.startsWith('/demo/')
  const sortedSessions = useMemo(
    () => [...sessions].sort((a, b) => Number(isDemoSession(a)) - Number(isDemoSession(b))),
    [sessions],
  )

  const refreshSessions = () => {
    if (DEMO) return
    fetch(`${API}/sessions`).then((r) => r.json()).then(setSessions).catch(() => {})
  }

  useEffect(() => { if (DEMO) return; refreshSessions() }, [])

  // single-session (history) view
  useEffect(() => {
    if (DEMO || view === 'live') return
    setLoading(true); setError(null); setConnected(false)
    fetch(`${API}/session/${view}/timeline`)
      .then((r) => {
        if (r.status === 404) throw Object.assign(new Error('not found'), { notFound: true })
        if (!r.ok) throw new Error('timeline load failed')
        return r.json()
      })
      .then(setSingle)
      .catch((e) => (e.notFound ? setView('live') : setError(e.message)))
      .finally(() => setLoading(false))

    const wsProto = window.location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = new WebSocket(`${wsProto}://${window.location.host}/ws/session/${view}`)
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
    return () => ws.close()
  }, [view])

  const bottomRef = useRef(null)
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [single?.events?.length])

  // live view: load + ws per running session
  useEffect(() => {
    if (DEMO || view !== 'live') return
    const running = sessions.filter((s) => s.status === 'running')
    const prevRefs = wsRefs.current
    if (running.length === 0) { setLiveMap({}); setConnected(false); return }
    setConnected(true)

    running.forEach((s) => {
      if (liveMap[s.id]) return
      fetch(`${API}/session/${s.id}/timeline`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return
          setLiveMap((m) => (m[s.id] ? m : { ...m, [s.id]: data }))
        })
        .catch(() => {})
    })

    const wsHostStr = wsHost()
    running.forEach((s) => {
      if (prevRefs.has(s.id)) return
      const ws = new WebSocket(`${wsHostStr}/ws/session/${s.id}`)
      ws.onmessage = (msg) => {
        let p; try { p = JSON.parse(msg.data) } catch { return }
        if (p.type === 'event') {
          setLiveMap((m) => {
            const cur = m[s.id]
            if (!cur) return m
            if (cur.events.some((e) => e.id === p.data.id)) return m
            return { ...m, [s.id]: { ...cur, events: [...cur.events, p.data] } }
          })
        }
        if (p.type === 'llm_call') {
          setLiveMap((m) => {
            const cur = m[s.id]
            if (!cur) return m
            const calls = cur.usage_calls || []
            if (calls.some((c) => c.id === p.data.id)) return m
            return { ...m, [s.id]: { ...cur, usage_calls: [...calls, p.data] } }
          })
        }
        if (p.type === 'session_end') {
          setLiveMap((m) => {
            const cur = m[s.id]
            if (!cur) return m
            return { ...m, [s.id]: { ...cur, session: { ...cur.session, status: 'completed' } } }
          })
          refreshSessions()
        }
      }
      prevRefs.set(s.id, ws)
    })

    prevRefs.forEach((ws, id) => {
      if (!running.some((s) => s.id === id)) { ws.close(); prevRefs.delete(id) }
    })
  }, [view, sessions, sessions.filter((s) => s.status === 'running').length]) // eslint-disable-line

  const running = sortedSessions.filter((s) => s.status === 'running')
  const openLive = () => setView('live')
  const openSingle = (id) => setView(id)
  const singleTitle =
    single?.session?.prompt || single?.session?.project_path.split('/').pop() || '历史会话'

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
        <SessionPicker view={view} sessions={sortedSessions} onLive={openLive} onSelect={openSingle} />
      </aside>

      <main className="flex-1 overflow-y-auto min-w-0">
        <header className="topbar">
          <div className="md:hidden display" style={{ fontSize: '1.3rem' }}>cc·live</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="topbar__title">{view === 'live' ? 'Live · 正在工作中' : singleTitle}</div>
            {view !== 'live' && single?.session && (
              <div className="topbar__path">{single.session.project_path}</div>
            )}
          </div>
          <StatusBadge connected={connected} live={view === 'live'} runningCount={running.length} demo={DEMO} />
        </header>

        <div className="p-5">
          {error && view !== 'live' && (
            <div className="mb-5 text-sm text-[#a8431f] bg-[rgba(217,119,87,0.12)] border border-[rgba(217,119,87,0.4)] rounded-xl px-4 py-3">
              {error}
            </div>
          )}

          {view === 'live' ? (
            running.length === 0 ? (
              <div className="emptystate">
                <div className="display" style={{ fontSize: '3.2rem', lineHeight: 1 }}>🛌</div>
                <div style={{ marginTop: '0.6rem', fontSize: '0.9rem' }}>当前没有正在进行的会话</div>
                <div style={{ marginTop: '0.3rem', fontSize: '0.78rem', color: 'var(--muted)' }}>
                  新开 Claude Code 后，活动会自动出现在这里
                </div>
              </div>
            ) : (
              <div className="wall">
                {running.map((s) => (
                  <LiveSessionBlock
                    key={s.id}
                    sessionId={s.id}
                    session={liveMap[s.id]?.session}
                    agents={liveMap[s.id]?.agents || []}
                    events={liveMap[s.id]?.events || []}
                    usageCalls={liveMap[s.id]?.usage_calls || []}
                  />
                ))}
              </div>
            )
          ) : (
            <div className="space-y-5">
              {loading && <div className="term__empty" style={{ color: 'var(--muted)' }}>loading timeline…</div>}
              {single && (
                <section className="session">
                  <header className="session__bar">
                    <span className="led-dot" />
                    <div className="session__id">
                      <span className="session__title">replay · {single.session?.project_path?.split('/').pop()}</span>
                      <span className="session__path">{single.session?.project_path}</span>
                    </div>
                    {single.session?.start_time && (
                      <span className="session__start" title={`对话开始于 ${single.session.start_time}`}>
                        <i />{formatDateTime(single.session.start_time)}
                      </span>
                    )}
                  </header>
                  <UsageGauge calls={single.usage_calls || []} />
                  {(single.agents || []).length === 0 ? (
                    <div className="track track--empty">该会话暂无事件</div>
                  ) : (
                    (single.agents || []).map((agent, i) => (
                      <Workcell
                        key={agent.id}
                        agent={agent}
                        events={(single.events || []).filter((e) => e.agent_id === agent.id)}
                      />
                    ))
                  )}
                </section>
              )}
              <div ref={bottomRef} />
            </div>
          )}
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
