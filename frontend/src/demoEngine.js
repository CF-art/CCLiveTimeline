import { useEffect, useState } from 'react'

/* ============================================================
   demoEngine — 浏览器内模拟引擎（GitHub Pages 静态演示用）。
   跑在浏览器里、无网络，用假数据驱动完整的 UI：
     - live session 持续演化：事件 + LLM 用量随时间增长
     - completed session：一份固定但丰富的历史，可回放
   useDemo() 返回与后端 API 同形的状态，方便 App 直接复用
   （sessions[] / byId{id: {session, agents, events, usage_calls}}）。
   ============================================================ */

const nowIso = () => new Date().toISOString()
// 时间相对偏移：用以让假会话的 start_time 落在“几分钟前”
const minutesAgo = (min) => new Date(Date.now() - min * 60_000).toISOString()

// ---- 动作词库：type -> 常见 title/detail ----
const ACTIONS = {
  THINKING: {
    t: ['分析变更影响', '梳理依赖调用链', '制定重构方案', '排查失败原因', '规划测试策略'],
    d: ['读取上下文后推演步骤', '核对跨模块依赖', '比较两种实现取舍', '定位根因'],
  },
  READING: {
    t: ['读取 src/login.tsx', '查看 README 用法', '浏览现有测试', '打开 schema 定义', '阅读服务端路由'],
    d: ['扫描文件结构', 'ref 到相关调用点', '标记待改段落'],
  },
  WRITING: {
    t: ['更新 LoginForm 组件', '新增 useAuth hook', '修改路由配置', '重构 utils/format', '补一段类型定义'],
    d: ['改动 3 处', '更新 import', '格式化代码', '补齐注释'],
  },
  RUNNING: {
    t: ['npm test -- --run', 'npx tsc --noEmit', 'python -m pytest', 'git diff --stat', 'npm run build'],
    d: ['退出码 0', '通过 42 项', '编译无错误', '产出 dist'],
  },
  TESTING: {
    t: ['跑单测 auth.spec', '验证接口响应', '执行 e2e 冒烟', '检查渲染快照'],
    d: ['12 通过 / 0 失败', '断言符合预期', '快照一致'],
  },
  WAITING: {
    t: ['等待 CI 构建', '等待用户确认', '等待依赖下载'],
    d: ['轮询中…', '阻塞在用户输入'],
  },
  MESSAGE: {
    t: ['向用户汇报进度', '说明当前阻塞项', '总结阶段性结论'],
    d: ['请求继续', '简述下一步'],
  },
  ERROR: {
    t: ['TypeScript 类型报错', '测试断言失败', '端口被占用', '网络请求超时'],
    d: ['ts(2322) 类型不匹配', 'expected true, got false', 'EADDRINUSE'],
  },
  SUCCESS: {
    t: ['全部测试通过', '构建成功', '重构完成'],
    d: ['68 ✓', 'dist 已产出', '无回归'],
  },
}

// 事件类型加权表（用于 tick 时概率抽样）
const TYPE_WEIGHTS = [
  ['THINKING', 0.26],
  ['RUNNING', 0.22],
  ['WRITING', 0.18],
  ['READING', 0.12],
  ['TESTING', 0.08],
  ['MESSAGE', 0.07],
  ['WAITING', 0.03],
  ['ERROR', 0.025],
  ['SUCCESS', 0.015],
]

function pickWeighted() {
  const r = Math.random()
  let acc = 0
  for (const [type, w] of TYPE_WEIGHTS) {
    acc += w
    if (r <= acc) return type
  }
  return 'THINKING'
}
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)] }

// 生成一条 llm_call（带漂移，让累计 token / 次数持续增长）
let _callId = 1000
function makeCall(sessionId, agentId) {
  _callId += 1
  const input = Math.round(26000 + Math.random() * 18000)
  const output = Math.round(200 + Math.random() * 2600)
  // 缓存读写：约 6 成命中，命中时读较大
  const hit = Math.random() < 0.6
  return {
    id: _callId,
    msg_id: `msg-demo-${_callId}`,
    session_id: sessionId,
    agent_id: agentId,
    timestamp: nowIso(),
    model: 'claude-sonnet-5',
    input_tokens: input,
    output_tokens: output,
    cache_read_input_tokens: hit ? Math.round(input * (0.4 + Math.random() * 0.5)) : 0,
    cache_creation_input_tokens: Math.random() < 0.4 ? Math.round(Math.random() * 8000) : 0,
    duration_ms: Math.round(900 + Math.random() * 3800),
  }
}

// 生成一条事件
let _eventId = 1
function makeEvent(type, sessionId, agentId) {
  const a = ACTIONS[type] || ACTIONS.THINKING
  return {
    id: _eventId++,
    session_id: sessionId,
    agent_id: agentId,
    timestamp: nowIso(),
    type,
    title: pick(a.t),
    detail: pick(a.d),
  }
}

// 给一个 timeline 预填若干“过去”的事件（带时间戳回推），让页面一进来就有内容
function backfill(sessionId, agentIds, count) {
  const out = []
  for (let i = 0; i < count; i++) {
    const type = pickWeighted().replace('ERROR', 'THINKING').replace('SUCCESS', 'WRITING') // 初始尽量平和
    const ev = makeEvent(type, sessionId, pick(agentIds))
    ev.timestamp = minutesAgo((count - i) * 0.4 + 1)
    out.push(ev)
  }
  return out
}

// ---- 种子数据 ----
function seed() {
  const liveId = 'demo-live'
  const doneId = 'demo-done'

  const liveAgents = [
    { id: 'claude', name: 'Claude', emoji: '👩‍💻', type: 'coding' },
    { id: 'sub-router', name: 'Sub · 路由泳道', emoji: '🤖', type: 'subagent' },
  ]
  const doneAgents = [
    { id: 'claude', name: 'Claude', emoji: '👩‍💻', type: 'coding' },
    { id: 'sub-qa', name: 'Sub · 测试泳道', emoji: '🤖', type: 'subagent' },
  ]

  const liveEvents = backfill(liveId, liveAgents.map(a => a.id), 18)
  const doneEvents = [
    ...backfill(doneId, doneAgents.map(a => a.id), 26),
    { ...makeEvent('TESTING', doneId, 'sub-qa'), id: _eventId++, timestamp: minutesAgo(52) },
    { ...makeEvent('SUCCESS', doneId, 'claude'), id: _eventId++, timestamp: minutesAgo(50) },
    { ...makeEvent('START', doneId, 'claude'), id: _eventId++, timestamp: minutesAgo(95), title: 'Session 开始', detail: 'atem 项目' },
  ]
  doneEvents.sort((a, b) => (a.timestamp < b.timestamp ? -1 : 1))

  const liveCalls = []
  for (let i = 0; i < 9; i++) liveCalls.push(makeCall(liveId, pick(liveAgents.map(a => a.id))))
  const doneCalls = []
  for (let i = 0; i < 14; i++) doneCalls.push(makeCall(doneId, pick(doneAgents.map(a => a.id))))

  const liveSession = {
    id: liveId,
    project_path: '/apps/atelier/auth-service',
    prompt: '重构登录模块：拆分 hook、补单元测试',
    start_time: minutesAgo(38),
    end_time: null,
    status: 'running',
    event_count: liveEvents.length,
  }
  const doneSession = {
    id: doneId,
    project_path: '/apps/atelier/pipeline',
    prompt: '修复 CI 构建缓存导致的偶发失败',
    start_time: minutesAgo(95),
    end_time: minutesAgo(24),
    status: 'completed',
    event_count: doneEvents.length,
  }

  return {
    sessions: [liveSession, doneSession],
    byId: {
      [liveId]: { session: liveSession, agents: liveAgents, events: liveEvents, usage_calls: liveCalls },
      [doneId]: { session: doneSession, agents: doneAgents, events: doneEvents, usage_calls: doneCalls },
    },
  }
}

/* ============================================================
   useDemo — React hook：持有并定时推进 demo 状态
   enabled=false（实时模式）时不生成/不推进，避免无谓重渲染。
   ============================================================ */
const EMPTY = { sessions: [], byId: {} }

export function useDemo(enabled = true) {
  const [state, setState] = useState(() => (enabled ? seed() : EMPTY))

  useEffect(() => {
    if (!enabled) return
    const id = setInterval(() => {
      setState((prev) => {
        const liveId = 'demo-live'
        const cur = prev.byId[liveId]
        const events = [...cur.events]
        const calls = [...cur.usage_calls]

        // 追加 0–2 条 llm_call
        const callN = Math.random() < 0.35 ? 2 : 1
        for (let i = 0; i < callN; i++) {
          calls.push(makeCall(liveId, pick(cur.agents.map(a => a.id))))
        }

        // 追加 1 条事件
        const type = pickWeighted()
        events.push(makeEvent(type, liveId, pick(cur.agents.map(a => a.id))))

        return {
          sessions: prev.sessions.map(s => (s.id === liveId ? { ...s, event_count: events.length } : s)),
          byId: {
            ...prev.byId,
            [liveId]: { ...cur, events, usage_calls: calls },
          },
        }
      })
    }, 750)
    return () => clearInterval(id)
  }, [enabled])

  // liveMap：仅 running 会话；history：仅 completed
  const liveMap = {}
  const history = {}
  for (const id of Object.keys(state.byId)) {
    const t = state.byId[id]
    if (t.session.status === 'running') liveMap[id] = t
    else history[id] = t
  }

  return { sessions: state.sessions, liveMap, history }
}
