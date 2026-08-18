"""ClaudeCode Live Timeline 数据模型。

对应 PRD 第 12 节的数据模型：Agent / Session / AgentEvent。
"""
from __future__ import annotations

import enum
from datetime import datetime, timezone

from sqlalchemy import Column
from sqlalchemy.dialects.sqlite import JSON
from sqlmodel import Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class SessionStatus(str, enum.Enum):
    RUNNING = "running"
    COMPLETED = "completed"
    ERROR = "error"


class EventType(str, enum.Enum):
    """PRD 第 11 节定义的事件类型。"""

    THINKING = "THINKING"
    READING = "READING"
    WRITING = "WRITING"
    RUNNING = "RUNNING"
    TESTING = "TESTING"
    ERROR = "ERROR"
    SUCCESS = "SUCCESS"
    WAITING = "WAITING"
    # 额外的元事件
    MESSAGE = "MESSAGE"
    START = "START"

    @property
    def emoji(self) -> str:
        return {
            EventType.THINKING: "🧠",
            EventType.READING: "📖",
            EventType.WRITING: "✏️",
            EventType.RUNNING: "🔧",
            EventType.TESTING: "🧪",
            EventType.ERROR: "🐛",
            EventType.SUCCESS: "🎉",
            EventType.WAITING: "☕",
            EventType.MESSAGE: "💬",
            EventType.START: "🚀",
        }[self]


class Agent(SQLModel, table=True):
    """执行工作的实体。"""

    id: str = Field(primary_key=True)          # e.g. "claude"
    name: str
    emoji: str = "👩‍💻"
    type: str = "coding"                        # coding / testing / research ...
    created_at: datetime = Field(default_factory=utcnow)


class Session(SQLModel, table=True):
    """一次 Claude Code 工作过程。"""

    id: str = Field(primary_key=True)
    project_path: str
    prompt: str = ""
    start_time: datetime = Field(default_factory=utcnow)
    end_time: datetime | None = None
    status: SessionStatus = Field(default=SessionStatus.RUNNING)


class AgentEvent(SQLModel, table=True):
    """Agent 行为事件。"""

    id: int | None = Field(default=None, primary_key=True)
    session_id: str = Field(index=True)
    agent_id: str = Field(default="claude", index=True)
    timestamp: datetime = Field(default_factory=utcnow, index=True)
    type: EventType
    title: str
    detail: str = ""
    extra: dict = Field(default_factory=dict, sa_column=Column(JSON))


class LlmCall(SQLModel, table=True):
    """一次 LLM 调用的用量遥测。

    由 transcript 通道按 assistant 消息的 message.id 归组生成：
    同一次流式调用（thinking/text/tool_use 块）共享同一个 usage 累计值，
    故 token 只计一份；单次耗时 = 该调用首个块到末个块的跨度。
    注意：TTFT（首字符响应时长）transcript 拿不到，需上游代理，本项目不统计。
    """

    id: int | None = Field(default=None, primary_key=True)
    session_id: str = Field(index=True)
    agent_id: str = Field(default="claude", index=True)
    msg_id: str = Field(index=True)
    model: str = ""
    timestamp: datetime = Field(default_factory=utcnow, index=True)
    input_tokens: int = 0
    output_tokens: int = 0
    cache_read_input_tokens: int = 0
    cache_creation_input_tokens: int = 0
    duration_ms: int = 0
