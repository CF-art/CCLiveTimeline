import React from 'react'
import { eventMeta, formatTime } from './eventMeta.js'

/* ============================================================
   Canvas — 一位发光伙伴的"现场"。
   每个 session/agent 是一位正在工作的光心伙伴：
     - 放大像素骨架（14×20）提供身体
     - 眼睛 / 触角 / 心核灯 是独立的可动层，随状态做身体语言
     - 现场道具(文档/代码/烧杯/日志/警报…)表达"它在做什么"的环境上下文
     - 纵向时间线记录它走过的每一步动作
   ============================================================ */

// ---- 骨架调色（字符 -> 颜色）----
const PALETTE = {
  h: 'var(--robot-hi)',   // 晴蓝高光
  D: 'var(--robot)',      // 主体暮蓝
  d: 'var(--robot-dark)', // 暗部深蓝
  M: 'var(--metal)',      // 柔和雾灰（柔光框架）
  L: 'var(--metal-hi)',   // 雾灰高光
  P: 'var(--amber)',      // 心核晨曦灯
}

// ---- 静态骨架（14 宽 × 20 高）。眼/臂/天线/道具为独立动画层。----
const SKELETON = [
  // 0  头顶
  '..hhhhhhhhhhhh..',
  // 1
  '.hDDDDDDDDDDDDh.',
  // 2  (眼睛放这层)
  '.hDDDDDDDDDDDDh.',
  // 3  头底
  '..hhhhhhhhhhhh..',
  // 4  颈/肩
  '...DDDDDDDDDD...',
  // 5
  '..DhhhhhhhhhhD..',
  // 6  躯干上
  '.DhDDDDDDDDDDhD.',
  // 7
  '.DhDDDDDDDDDDhD.',
  // 8  (胸口灯)
  '.DhDMLLDDDLLMDhD',
  // 9
  '.DhDDDDDDDDDDhD.',
  // 10
  '.DhhhhhhhhhhhhD.',
  // 11 髋
  '..DDDDDDDDDDDD..',
  // 12 左/右腿根
  '...DDD....DDD...',
  // 13
  '...MMM....MMM...',
  // 14
  '..LLMML..LLMML..',
  // 15
  '..LMMML..LMMML..',
  // 16 底
  '..DDDDD..DDDDD..',
  // 17
  '.DDDDDDDDDDDDDD.',
  // 18
  '..DDDDDDDDDDDD..',
  // 19 脚
  '...LLLL..LLLL...',
]

// ---- 每个状态：身体语言（光弧小臂/眼睛/道具）+ CSS 类 ----
// eye: 瞳孔水平/垂直偏移量   -- 决定视线方向
// arm: 光弧小臂角度/动作       -- 由 class 驱动的 CSS 变换
// prop: 现场道具关键词       -- 渲染对应像素道具
// pulse: 胸口灯呼吸 / 状态灯闪烁

// 眼瞳最大偏移量（叠加后乘以 3px）
const MI = 1

const POSE_MAP = {
  idle:     { eye: { x: 0, y: 0 },    cls: 'pose-idle',   name: '待机待命中', prop: null },
  THINKING: { eye: { x:  MI, y: -1 }, cls: 'pose-think',  name: '思考中',    prop: 'thinking' },
  READING:  { eye: { x: 0, y:  MI },  cls: 'pose-read',   name: '阅读',      prop: 'reading' },
  WRITING:  { eye: { x: -MI, y: MI }, cls: 'pose-write',  name: '写码',      prop: 'writing' },
  RUNNING:  { eye: { x: MI, y: 0 },   cls: 'pose-run',    name: '执行',      prop: 'running' },
  TESTING:  { eye: { x: 0, y: MI },   cls: 'pose-test',   name: '测试',      prop: 'testing' },
  WAITING:  { eye: { x: 0, y: 0 },    cls: 'pose-wait',   name: '等待中',    prop: 'waiting' },
  done:     { eye: { x: 0, y: MI },   cls: 'pose-done',   name: '已完成',    prop: null },
  error:    { eye: { x: 0, y: 0 },    cls: 'pose-error',  name: '出错',      prop: null },
}

/* ============================================================
   Robot — 像素机器人的可视化
   ============================================================ */
function Robot({ pose, accent }) {
  const p = POSE_MAP[pose] || POSE_MAP.idle
  return (
    <div
      className={`bot ${p.cls}`}
      style={{ '--robot-hi': accent.hi, '--robot': accent.main, '--robot-dark': accent.dark }}
      aria-hidden="true"
    >
      {/* 静态骨架 */}
      <div className="bot__grid">
        {SKELETON.flatMap((row, r) =>
          row.split('').map((ch, c) => (
            <span key={`${r}-${c}`} style={{ background: PALETTE[ch] || 'transparent' }} />
          ))
        )}
      </div>

      {/* 眼睛（两个, 跟随视线） */}
      <span className="bot__eye bot__eye--l" style={{ '--ex': `${p.eye.x * 3}px`, '--ey': `${p.eye.y * 3}px` }} />
      <span className="bot__eye bot__eye--r" style={{ '--ex': `${p.eye.x * 3}px`, '--ey': `${p.eye.y * 3}px` }} />

      {/* 天线 + 状态灯 */}
      <span className="bot__antenna" />
      <span className="bot__light" />

      {/* 光弧小臂（左右，做动作） */}
      <span className="bot__arm bot__arm--l" />
      <span className="bot__arm bot__arm--r" />

      {/* 胸口进度灯 */}
      <span className="bot__chestled" />

      {/* 现场道具 */}
      <Prop kind={p.prop} />
    </div>
  )
}

/* ============================================================
   Prop — 现场道具：Reading 一页纸 / Writing 代码页 / Running
   滚动日志 / Testing 烧杯 / Thinking 记忆泡 / Waiting 待机牌
   ============================================================ */
function Prop({ kind }) {
  if (!kind) return null
  switch (kind) {
    case 'reading':
      return (
        <div className="prop prop--reading">
          <div className="prop__page" />
          <div className="prop__page prop__page--back" />
        </div>
      )
    case 'writing':
      return (
        <div className="prop prop--writing">
          <div className="prop__code">
            <i /><i /><i /><i />
            <b />
          </div>
        </div>
      )
    case 'running':
      return (
        <div className="prop prop--running">
          <div className="prop__log">
            <span>ok</span>
            <span>run</span>
            <span>▶</span>
          </div>
        </div>
      )
    case 'testing':
      return (
        <div className="prop prop--testing">
          <span className="prop__bubble" />
          <span className="prop__bubble" />
          <span className="prop__flask" />
        </div>
      )
    case 'thinking':
      return (
        <div className="prop prop--thinking">
          <span className="prop__dot" /><span className="prop__dot" /><span className="prop__dot" />
        </div>
      )
    case 'waiting':
      return <div className="prop prop--waiting"><span className="prop__idle">待机</span></div>
    default:
      return null
  }
}

/* ============================================================
   时间线节点 — 工作足迹的一行
   每行：时间 + 图标 + 简要说明(title · detail前几个字) + ×N
   ============================================================ */
function TrackNode({ group, isActive, selected, onSelect }) {
  const meta = eventMeta(group.first.type)
  // 简要说明：title 为主，detail 完整拼接为辅（显示全，换行交给 CSS）
  const detail = (group.last?.detail || group.first?.detail || '').trim()
  const brief = group.first.title
    ? (detail && detail !== group.first.title ? `${group.first.title} · ${detail}` : group.first.title)
    : (detail || meta.label)
  // 展开时展示每一次的细节（去重，保持顺序）
  const uniqDetails = []
  for (const ev of group.events) {
    const d = (ev.detail || '').trim()
    if (d && !uniqDetails.includes(d)) uniqDetails.push(d)
  }
  return (
    <div
      className={`tnode tnode--btn ${isActive ? 'tnode--active' : ''} ${selected ? 'is-selected' : ''} tnode--${group.first.type.toLowerCase()}`}
      role="button"
      tabIndex={0}
      onClick={() => onSelect(group)}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(group) } }}
    >
      <span className="tnode__time">{formatTime(group.first.timestamp)}</span>
      <div
        className="tnode__mark"
        style={{
          '--node-color': meta.color,
          '--node-dim': `${meta.color}55`,
        }}
      >
        <span className="tnode__emoji">{meta.emoji}</span>
      </div>
      <span className="tnode__brief">{brief}</span>
      {group.count > 1 && <span className="tnode__count">×{group.count}</span>}
      <div className="tnode__tip">
        <div className="tnode__tip-title">{meta.label}{group.count > 1 ? ` ×${group.count}` : ''}</div>
        {!!group.first.title && <div className="tnode__tip-sub">{group.first.title}</div>}
        {uniqDetails.length > 0 && (
          <div className="tnode__tip-detail">
            {uniqDetails.slice(0, 8).map((d, i) => (
              <div key={i} className="tnode__tip-line">› {d.slice(0, 120)}{d.length > 120 ? '…' : ''}</div>
            ))}
            {uniqDetails.length > 8 && <div className="tnode__tip-more">+{uniqDetails.length - 8} more</div>}
          </div>
        )}
      </div>
    </div>
  )
}

/* ============================================================
   Workcell — 一个 agent 的整块工作台
   ============================================================ */
const ACTION_TYPES = new Set([
  'READING', 'THINKING', 'WRITING', 'RUNNING', 'TESTING', 'WAITING', 'ERROR', 'SUCCESS',
])

const STATE_POSE = {
  READING: 'READING', THINKING: 'THINKING', WRITING: 'WRITING',
  RUNNING: 'RUNNING', TESTING: 'TESTING', WAITING: 'WAITING',
  SUCCESS: 'done', ERROR: 'error',
}

function agentPose(events) {
  let last = null
  for (const ev of events) if (ACTION_TYPES.has(ev.type)) last = ev
  if (!last) return { pose: 'idle', text: 'waiting for first event…' }
  const pose = STATE_POSE[last.type] || 'idle'
  return { pose, text: POSE_MAP[pose]?.name || '' }
}

function collapseAdjacent(events) {
  // 相邻同类型即合并（不要求 title/detail 一致）：连续的 THINKING、连续的工具调用
  // 都合成一个 ×N 节点，hover 看每一次的细节。
  const groups = []
  for (const ev of events) {
    const prev = groups[groups.length - 1]
    if (prev && prev.first.type === ev.type) {
      prev.count += 1
      prev.last = ev
      prev.events.push(ev)
    } else {
      groups.push({ id: ev.id, count: 1, first: ev, last: ev, events: [ev] })
    }
  }
  return groups
}

const AGENT_ACCENTS = {
  claude: { main: '#3f7fb8', hi: '#6ba3d4', dark: '#2f5a83' },
  default: { main: '#3f7fb8', hi: '#6ba3d4', dark: '#2f5a83' },
}

export default function Workcell({ agent, events }) {
  const [selected, setSelected] = React.useState(null)
  const sorted = [...events].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
  // 轨道按时间正序折叠相邻同类，再反转使最新在顶部（从下到上推进）
  const chrono = [...sorted].reverse()
  const groups = collapseAdjacent(chrono).reverse()
  const { pose, text } = agentPose(events)
  // 当前动作 = 时间线上最后一个进行类动作（反转后即最靠下的那个）
  const activeIdx = groups.findIndex((g) => ACTION_TYPES.has(g.first.type))
  const accent = AGENT_ACCENTS[agent.id] || AGENT_ACCENTS.default
  const current = activeIdx >= 0 ? groups[activeIdx] : null
  const currentMeta = current ? eventMeta(current.first.type) : null

  return (
    <section className="workcell">
      {/* 机卡头 —— 名字 + 状态 */}
      <header className="wc__head">
        <span className="wc__number" aria-hidden="true">◈</span>
        <div className="wc__id">
          <span className="wc__name">{agent.name || agent.id}</span>
          <span className="wc__type">{agent.type}</span>
        </div>
        <div className="wc__aside">
          <span className={`wc__state wc__state--${pose.toLowerCase()}`}>
            <span className={`led-dot led-dot--${poseColor(pose)}`} />
            {text}
          </span>
          <span className="wc__count">{sorted.length} 步</span>
        </div>
      </header>

      {/* 现场 —— 发光伙伴 + 道具 */}
      <div className="wc__stage">
        <Robot pose={pose} accent={accent} />

        {/* 当前动作播报条 */}
        {current && currentMeta ? (
          <div className="wc__voice" style={{ '--voice': currentMeta.color }}>
            <span className="wc__voice-emoji">{currentMeta.emoji}</span>
            <span className="wc__voice-label">{currentMeta.label}</span>
            {current.first.title && <span className="wc__voice-title">{current.first.title}</span>}
            {current.count > 1 && <span className="wc__voice-count">×{current.count}</span>}
          </div>
        ) : (
          <div className="wc__voice wc__voice--quiet">
            <span>… {text}</span>
          </div>
        )}
      </div>

      {/* 动作时间线 —— 纵向工作足迹（从下到上推进，最新在顶部） */}
      {groups.length > 0 ? (
        <div className="track">
          {groups.map((g, i) => (
            <React.Fragment key={g.id}>
              <TrackNode group={g} isActive={i === activeIdx} selected={selected === g} onSelect={setSelected} />
              {i < groups.length - 1 && <span className="track__arrow" aria-hidden="true" />}
            </React.Fragment>
          ))}
        </div>
      ) : (
        <div className="track track--empty">还没有动作 · 正在安静守候</div>
      )}

      {/* 点击节点弹出的详情面板 */}
      {selected && (() => {
        const sm = eventMeta(selected.first.type)
        const uniq = []
        for (const ev of selected.events) {
          const d = (ev.detail || '').trim()
          if (d && !uniq.includes(d)) uniq.push(d)
        }
        return (
          <div className="wc__detail" style={{ '--dc': sm.color }}>
            <div className="wc__detail-head">
              <span className="wc__detail-title">{sm.emoji} {sm.label}{selected.count > 1 ? ` ×${selected.count}` : ''}</span>
              <span className="wc__detail-time">{formatTime(selected.first.timestamp)}</span>
              <button type="button" className="wc__detail-close" onClick={() => setSelected(null)} aria-label="关闭">✕</button>
            </div>
            {selected.first.title && <div className="wc__detail-sub">{selected.first.title}</div>}
            {uniq.length > 0 && (
              <div className="wc__detail-lines">
                {uniq.map((d, i) => <div key={i} className="wc__detail-line">› {d}</div>)}
              </div>
            )}
            <div className="wc__detail-hint">再次点击其他节点可切换查看</div>
          </div>
        )
      })()}
    </section>
  )
}

function poseColor(pose) {
  if (pose === 'error') return 'red'
  if (pose === 'done') return 'green'
  if (pose === 'idle') return 'off'
  return 'amber'
}
