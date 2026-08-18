import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 开发时把 /api 与 /ws 代理到后端；端口从环境变量读取，默认 8000
const backend = process.env.CCLIVE_BACKEND || 'http://127.0.0.1:8000'

// 静态演示模式：CCLIVE_DEMO=1 时由浏览器内 mock 引擎驱动假数据，
// base 指向 GitHub Pages 子路径（可用 CCLIVE_BASE 覆盖）。
const demo = process.env.CCLIVE_DEMO === '1'

export default defineConfig({
  plugins: [react()],
  base: process.env.CCLIVE_BASE || (demo ? '/ClaudeCodeLiveTimeline/' : '/'),
  define: { __DEMO__: demo },
  server: {
    port: process.env.CCLIVE_FRONTEND_PORT ? Number(process.env.CCLIVE_FRONTEND_PORT) : 5173,
    strictPort: true,
    proxy: {
      '/api': { target: backend, changeOrigin: true, ws: true },
      '/ws': { target: backend, changeOrigin: true, ws: true },
    },
  },
})
