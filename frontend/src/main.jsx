import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import Intro from './Intro.jsx'
import './index.css'

// 静态演示开关：Pages 构建时由 Vite define 注入 __DEMO__=true。
// true → 演示页（Intro 介绍 + 模拟引擎 Demo）；false → 实时工具页。
const DEMO = typeof __DEMO__ !== 'undefined' ? __DEMO__ : false

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {DEMO ? (
      <div className="demo-page">
        <Intro />
        <main id="demo" className="demo-stage">
          <App />
        </main>
      </div>
    ) : (
      <App />
    )}
  </React.StrictMode>,
)
