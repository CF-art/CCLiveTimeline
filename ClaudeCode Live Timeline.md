产品定位调整为：

> **ClaudeCode Live Timeline：一个自动连接 Claude Code 的多 Agent 活动时间线系统，让开发者以可视化方式观察 Agent 在什么时候、做了什么。**

它不是 Dashboard，也不是 Agent 游戏，而是 **Coding Agent Observability Layer**。

---

# ClaudeCode Live Timeline

## Product Requirements Document (PRD)

**Version:** MVP v0.1
**Status:** Draft
**Product Type:** Developer Tool
**Category:** Coding Agent Observability

---

# 1. 产品概述

## 1.1 产品简介

ClaudeCode Live Timeline 是一个用于观察 Claude Code 工作过程的可视化工具。

它自动 attach Claude Code Session，收集 Agent 行为事件，并按照 Agent 维度展示时间线。

用户可以看到：

* 哪个 Agent
* 在什么时间
* 执行了什么动作
* 当前处于什么状态
* 修改了什么内容
* 遇到了什么问题

核心体验：

```
Claude Code
     |
     |
 Agent Events
     |
     |
 ClaudeCode Live Timeline
     |
     |
 Visual Timeline
```

---

# 2. 背景与问题

## 2.1 当前问题

Claude Code 等 Coding Agent 已经可以完成复杂开发任务，但当前交互方式存在：

### 黑盒问题

用户只能看到：

```
Claude is working...
```

不知道：

* 它在分析什么
* 它修改了什么
* 是否卡住
* 是否重复尝试

---

### 长任务等待问题

例如：

```
Implement feature X

Claude:
Running tests...
```

等待 10 分钟。

用户缺少：

* 进度感
* 信任感
* 状态反馈

---

### 缺少 Agent 历史记录

任务结束后：

```
Done.
```

但用户不知道：

* Agent 做了哪些步骤
* 为什么这么修改
* 哪些地方失败过

---

# 3. 产品目标

## 3.1 核心目标

构建一个：

> 面向 Coding Agent 的实时行为时间线系统。

---

## 3.2 MVP 成功标准

用户运行：

```bash
cc-live
```

然后：

1. 自动启动 Claude Code
2. 自动创建 Session
3. 自动收集 Agent Event
4. 浏览器展示实时 Timeline

用户无需：

* 手动配置 session
* 手动启动 dashboard
* 手动查看日志

---

# 4. 产品定位

## 不做

❌ IDE 替代品

❌ Agent 自动编程平台

❌ 多 Agent 编排平台

❌ 游戏化 Agent 世界

---

## 做

✅ Agent Observability

✅ Coding Session Replay

✅ Agent Activity Timeline

---

# 5. 用户角色

| 用户        | 需求                    |
| --------- | --------------------- |
| 个人开发者     | 了解 Claude 正在做什么       |
| 高级开发者     | 分析 Agent 行为           |
| Agent 开发者 | 研究 Coding Agent Trace |

---

# 6. 核心用户故事

## Story 1

### 观察 Agent 工作

作为开发者：

> 我希望 Claude 写代码时，可以看到它当前正在做什么。

期望：

```
👩‍💻 Claude

10:01

🧠 Analyze project


10:03

📖 Read:

models.py


10:06

✏️ Modify:

api.py
```

---

## Story 2

### 查看多个 Agent

未来：

```
👩‍💻 Claude

Implement feature


🧪 Test Agent

Running tests


🔍 Research Agent

Searching docs
```

每个 Agent 有独立时间线。

---

## Story 3

### 回放一次开发过程

任务完成后：

```
Replay Session

10:00
Claude started

10:05
Modified API

10:15
Fixed test

10:20
Completed
```

---

# 7. 产品核心概念

## 7.1 Session

一次 Claude Code 工作过程。

例如：

```
Session:

Implement DataGap API

Start:
2026-08-09 10:00

End:
2026-08-09 10:35
```

---

## 7.2 Agent

执行工作的实体。

MVP：

一个 Session 默认一个 Agent：

```
👩‍💻 Claude
```

未来：

```
👩‍💻 Coding Agent

🧪 Testing Agent

🔍 Research Agent

🧐 Review Agent
```

---

## 7.3 Event

Agent 行为。

例如：

```
10:03

📖 Read file

models.py
```

---

# 8. MVP 功能范围

# P0 功能

## 8.1 自动 Attach Claude Code

### 用户体验

用户执行：

```bash
cc-live
```

系统：

```
cc-live

 |
 |
 Start Claude Code

 |
 |
 Create Session

 |
 |
 Open Browser
```

---

## 8.2 Event Collector

负责：

* 接收 Claude Code event
* 转换统一格式
* 保存

输入：

```
Claude Event
```

输出：

```
AgentEvent
```

---

## 8.3 Agent Timeline

核心页面。

展示：

```
👩‍💻 Claude
--------------------------------


10:01

🧠 Thinking

Analyze API design


10:03

📖 Reading

models.py


10:06

✏️ Writing

service.py


10:10

🔧 Running

pytest

```

---

## 8.4 实时刷新

要求：

事件发生：

```
Claude Event
```

1 秒内：

```
Browser Timeline Update
```

---

# 9. UI 设计

## 9.1 主页面

```
+--------------------------------+

ClaudeCode Live Timeline


Project:
CMJT


Status:
🟢 Running


+--------------------------------+


👩‍💻 Claude


10:01

🧠 Thinking

Analyze repository


10:03

📖 Read

datagap/models.py


10:08

✏️ Modified

api.py


---------------------------------


🧪 Test Agent


10:10

▶ Running pytest


---------------------------------

```

---

# 10. Timeline 设计

## 10.1 Agent Swimlane

推荐视觉：

```
Time →

10:00       10:10       10:20


👩‍💻 Claude

🧠──📖──✏️──🔧──🎉


🧪 Test

          🧪──❌──✅


🔍 Search

    🔎──📚
```

---

# 11. Event 类型

MVP：

| 类型       | Emoji | 说明   |
| -------- | ----- | ---- |
| THINKING | 🧠    | 分析   |
| READING  | 📖    | 读取文件 |
| WRITING  | ✏️    | 修改文件 |
| RUNNING  | 🔧    | 执行命令 |
| TESTING  | 🧪    | 测试   |
| ERROR    | 🐛    | 错误   |
| SUCCESS  | 🎉    | 成功   |
| WAITING  | ☕     | 等待   |

---

# 12. 数据模型

## Agent

```python
class Agent:

    id: str

    name: str

    emoji: str

    type: str
```

Example:

```json
{
"id":"claude",

"name":"Claude",

"emoji":"👩‍💻",

"type":"coding"
}
```

---

## Session

```python
class Session:

    id:str

    project_path:str

    start_time:datetime

    end_time:datetime

    status:str
```

---

## Event

```python
class AgentEvent:

    id:int

    session_id:str

    agent_id:str

    timestamp:datetime

    type:str

    title:str

    detail:str

    metadata:json
```

---

# 13. 技术架构

```
                 Claude Code

                     |
                     |

              Hook Adapter

                     |

              Event Collector

                     |

               SQLite

                     |

          Timeline Processor

                     |

              WebSocket

                     |

              React UI

```

---

# 14. 技术选型

## Backend

* Python
* FastAPI
* SQLModel
* SQLite
* WebSocket

## Frontend

* React
* Vite
* TailwindCSS

## 可视化

MVP：

* CSS Timeline

未来：

* SVG
* Canvas
* PixiJS

---

# 15. API

## 创建 Session

```
POST /api/session
```

---

## 上报 Event

```
POST /api/events
```

Request:

```json
{
"agent":"claude",

"type":"WRITING",

"title":"Modified file",

"detail":"api.py"
}
```

---

## 获取 Timeline

```
GET /api/session/{id}/timeline
```

---

## WebSocket

```
WS /ws/session/{id}
```

---

# 16. MVP 非目标

暂不实现：

* Agent 自动决策
* Agent 自动协作
* AI Review
* Memory
* 代码修改建议
* 云端服务

---

# 17. 后续版本规划

# v0.2 Semantic Event

加入 LLM 理解。

Before:

```
cat models.py
grep taxonomy
```

After:

```
🧠 Understanding data model
```

---

# v0.3 Multi Agent

支持：

```
👩‍💻 Claude

🧪 Test Agent

🔍 Research Agent

🧐 Reviewer
```

---

# v0.4 Replay

支持：

```
Replay Session

▶
```

---

# v0.5 Agent Observability Platform

类似：

```
OpenTelemetry

for Coding Agents
```

增加：

* Trace
* Span
* Token
* Cost
* Latency

---

# 18. MVP 开发任务拆分

## Phase 1

Event Infrastructure

* [ ] cc-live CLI
* [ ] Claude attach
* [ ] Event collector

## Phase 2

Backend

* [ ] Session model
* [ ] Event model
* [ ] Timeline API

## Phase 3

Frontend

* [ ] Agent card
* [ ] Timeline
* [ ] WebSocket

## Phase 4

Polish

* [ ] Emoji system
* [ ] Animations
* [ ] Replay

---

# 19. 产品愿景

ClaudeCode Live Timeline 最终目标：

> 让 Coding Agent 的工作过程像人类开发一样可见、可理解、可回放。

从：

```
Claude is working...
```

变成：

```
👩‍💻 Claude

10:01
🧠 Understand architecture

10:06
✏️ Implement API

10:12
🧪 Verify tests

10:20
🎉 Completed
```

---

**MVP 核心原则：**

先做好“一次 Claude Code Session 的可视化时间线”。

不要追求复杂 Agent 世界，Timeline 本身就是产品核心。
