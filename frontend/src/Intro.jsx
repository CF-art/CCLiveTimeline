import React from 'react'

/* ============================================================
   Intro — 演示页上部「介绍」Hero。
   只有静态演示页（__DEMO__）会出现；实时工具页不渲染它。
   风格与整体「晨光观测台」一致：暖纸、发光、Jersey 10 标题、
   stagger 进场，底部一个按钮平滑滚到下方 Demo。
   ============================================================ */

const FEATURES = [
  {
    icon: '🛰',
    title: '旁路观察',
    desc: '只读监听，恒 exit 0，不影响 Claude Code 干活',
    color: '#54b0c6',
  },
  {
    icon: '🌊',
    title: '多 Agent 泳道',
    desc: '主 Agent 与 Subagent 各占一条，各干各的',
    color: '#dd7aa6',
  },
  {
    icon: '📈',
    title: '实时纵向时间线',
    desc: '每步动作合并成节点，从下到上推进，hover 看细节',
    color: '#80b25e',
  },
  {
    icon: '◈',
    title: 'LLM 用量读数',
    desc: 'token 进出 / 缓存命中 / 单次耗时，一眼看清',
    color: '#e0a32e',
  },
]

export default function Intro() {
  const scrollToDemo = () => {
    document.getElementById('demo')?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <section className="intro">
      <div className="app-bg" aria-hidden="true" />

      <div className="intro__inner">
        {/* 品牌行 */}
        <div className="intro__brand">
          <span className="intro__brand-logo">
            <span className="intro__led" aria-hidden="true" />
          </span>
          <span className="rail__brand">
            <span>cc</span>
            <span className="accent">live</span>
            <span>·timeline</span>
          </span>
          <span className="eyebrow">agent observability layer</span>
        </div>

        {/* 一句话主标题 */}
        <div className="intro__hero">
          <h1 className="intro__title display">
            看着你的 <em className="intro__accent">Agent</em>
            <br />
            到底在<span className="intro__work">忙什么</span>
          </h1>
          <p className="intro__lede">
            一个旁路观察 Claude Code 的多 Agent 活动时间线工具：
            每个会话是一处「晨光观测台」，谁在做什么、做到哪、花了多少
            token —— 都实时摆在纸面上。
          </p>
        </div>

        {/* 特性卡片 */}
        <div className="intro__features">
          {FEATURES.map((f, i) => (
            <div className="intro__card" key={f.title} style={{ '--fcolor': f.color, '--fi': i }}>
              <span className="intro__card-icon">{f.icon}</span>
              <div className="intro__card-body">
                <span className="intro__card-title">{f.title}</span>
                <span className="intro__card-desc">{f.desc}</span>
              </div>
            </div>
          ))}
        </div>

        {/* 进入 Demo */}
        <button className="intro__cta" onClick={scrollToDemo}>
          <span className="intro__cta-led" aria-hidden="true" />
          进入 Live&nbsp;Demo
          <span className="intro__cta-arrow">↓</span>
        </button>
        <div className="intro__foot">往下滚动，看一位 Agent 正在实时工作</div>
      </div>
    </section>
  )
}
