// 事件类型映射（对应 PRD 第 11 节）
// group: 动画分组，同类动作共用同一种动画
//   progress 进行类 | success 成功 | error 错误 | state 状态
// 色板：为 "Cozy Terminal" 深色屏微调过的暖磷光色
export const EVENT_META = {
  THINKING: { emoji: '🧠', label: 'Thinking', color: '#b08cf2', group: 'progress' },
  READING: { emoji: '📖', label: 'Reading', color: '#68a5e8', group: 'progress' },
  WRITING: { emoji: '✏️', label: 'Writing', color: '#e0a32e', group: 'progress' },
  RUNNING: { emoji: '🔧', label: 'Running', color: '#43a97f', group: 'progress' },
  TESTING: { emoji: '🧪', label: 'Testing', color: '#dd7aa6', group: 'progress' },
  ERROR: { emoji: '🐛', label: 'Error', color: '#d36a5a', group: 'error' },
  SUCCESS: { emoji: '🎉', label: 'Success', color: '#80b25e', group: 'success' },
  WAITING: { emoji: '☕', label: 'Waiting', color: '#e0a32e', group: 'state' },
  MESSAGE: { emoji: '💬', label: 'Message', color: '#c9bfae', group: 'state' },
  START: { emoji: '🚀', label: 'Started', color: '#54b0c6', group: 'state' },
}

// 事件类型 -> 动画 className
export function eventGroup(type) {
  return EVENT_META[type]?.group || 'state'
}

export function eventMeta(type) {
  return EVENT_META[type] || { emoji: '•', label: type || 'Event', color: '#94a3b8', group: 'state' }
}

export function formatTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return d.toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
}

// 带日期的完整时间（用于会话开始时间胶囊）：MM-DD HH:MM:SS
export function formatDateTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
