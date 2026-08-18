"""SQLite 存储层。

负责数据库连接、Session/Event 的基础 CRUD，以及将后端收罗的
原始告警解析为 Timeline 事件的核心逻辑（Timeline Processor，PRD 第 13 节）。
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from pathlib import Path

from sqlmodel import Session as DBSession
from sqlmodel import SQLModel, create_engine, delete, select

from .models import (Agent, AgentEvent, EventType, LlmCall, Session,
                     SessionStatus)

DB_PATH = Path(__file__).resolve().parent.parent / "data" / "cclive.db"


def get_engine(db_path: str | Path = DB_PATH):
    db_path = Path(db_path)
    db_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        f"sqlite:///{db_path}",
        connect_args={"check_same_thread": False},
    )
    SQLModel.metadata.create_all(engine)
    return engine


engine = get_engine()


def create_session(db: DBSession, project_path: str, prompt: str = "",
                   session_id: str | None = None) -> Session:
    """创建一次 Session，保证至少一个默认 Agent 存在。"""
    session = Session(
        id=session_id or str(uuid.uuid4()),
        project_path=project_path,
        prompt=prompt,
        start_time=datetime.now(timezone.utc),
        status=SessionStatus.RUNNING,
    )
    db.add(session)
    db.commit()
    db.refresh(session)

    # 默认 Agent
    agent = db.get(Agent, "claude")
    if agent is None:
        db.add(Agent(id="claude", name="Claude", emoji="👩‍💻", type="coding"))
        db.commit()
    return session


def end_session(db: DBSession, session_id: str, status: SessionStatus) -> None:
    session = db.get(Session, session_id)
    if session is None:
        return
    session.end_time = datetime.now(timezone.utc)
    session.status = status
    db.add(session)
    db.commit()


def delete_session(db: DBSession, session_id: str) -> bool:
    """删除一次 Session 及其全部事件（用于清理测试/误建的脏数据）。"""
    session = db.get(Session, session_id)
    if session is None:
        return False
    db.exec(delete(AgentEvent).where(AgentEvent.session_id == session_id))
    db.exec(delete(LlmCall).where(LlmCall.session_id == session_id))
    db.delete(session)
    db.commit()
    return True


def ensure_session(db: DBSession, session_id: str, project_path: str,
                   prompt: str = "") -> Session:
    """按 Claude session_id upsert 一个 Session（旁路观察到新会话时调用）。

    首次见面就创建，已存在则返回现有记录。
    """
    session = db.get(Session, session_id)
    if session is not None:
        return session
    return create_session(db, project_path, prompt, session_id=session_id)


def get_or_create_agent(db: DBSession, agent_id: str, name: str | None = None,
                        emoji: str = "👩‍💻", agent_type: str = "coding") -> Agent:
    agent = db.get(Agent, agent_id)
    if agent is None:
        agent = Agent(
            id=agent_id,
            name=name or agent_id,
            emoji=emoji,
            type=agent_type,
        )
        db.add(agent)
        db.commit()
        db.refresh(agent)
    return agent


def add_event(db: DBSession, session_id: str, agent_id: str,
              type_: EventType, title: str, detail: str = "",
              metadata_: dict | None = None,
              timestamp: datetime | None = None) -> AgentEvent:
    """新增一条 AgentEvent 并写入数据库。"""
    event = AgentEvent(
        session_id=session_id,
        agent_id=agent_id,
        timestamp=timestamp or datetime.now(timezone.utc),
        type=type_,
        title=title,
        detail=detail,
        extra=metadata_ or {},
    )
    db.add(event)
    db.commit()
    db.refresh(event)
    return event


def get_session(db: DBSession, session_id: str) -> Session | None:
    return db.get(Session, session_id)


def list_sessions(db: DBSession, limit: int = 50) -> list[Session]:
    stmt = select(Session).order_by(Session.start_time.desc()).limit(limit)
    return list(db.exec(stmt))


def list_agents(db: DBSession) -> list[Agent]:
    return list(db.exec(select(Agent).order_by(Agent.created_at)))


def get_timeline(db: DBSession, session_id: str) -> dict:
    """获取一次 Session 的完整 Timeline（Session + Agents + Events + 用量）。"""
    session = db.get(Session, session_id)
    if session is None:
        return None

    events = list(
        db.exec(
            select(AgentEvent)
            .where(AgentEvent.session_id == session_id)
            .order_by(AgentEvent.timestamp.asc(), AgentEvent.id.asc())
        )
    )
    agents = list(db.exec(select(Agent).order_by(Agent.created_at)))
    calls = list(
        db.exec(
            select(LlmCall)
            .where(LlmCall.session_id == session_id)
            .order_by(LlmCall.timestamp.asc(), LlmCall.id.asc())
        )
    )

    return {
        "session": _session_payload(session),
        "agents": [_agent_payload(a) for a in agents],
        "events": [_event_payload(e) for e in events],
        "usage_calls": [_llmcall_payload(c) for c in calls],
    }


def add_llm_call(db: DBSession, session_id: str, agent_id: str, msg_id: str,
                 model: str, timestamp, input_tokens: int, output_tokens: int,
                 cache_read: int, cache_creation: int, duration_ms: int) -> LlmCall:
    """落库一次 LLM 调用用量。"""
    call = LlmCall(
        session_id=session_id,
        agent_id=agent_id,
        msg_id=msg_id,
        model=model or "",
        timestamp=timestamp,
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cache_read_input_tokens=cache_read,
        cache_creation_input_tokens=cache_creation,
        duration_ms=max(0, duration_ms),
    )
    db.add(call)
    db.commit()
    db.refresh(call)
    return call


def usage_stats(calls: list[LlmCall]) -> dict:
    """把一组 LlmCall 聚合为用量统计：token 求和 + 单次耗时 avg/p99（秒）。

    耗时只统计 duration_ms > 0 的样本（单块消息无法算跨度）。
    """
    input_tokens = sum(c.input_tokens for c in calls)
    output_tokens = sum(c.output_tokens for c in calls)
    cache_read = sum(c.cache_read_input_tokens for c in calls)
    cache_creation = sum(c.cache_creation_input_tokens for c in calls)
    dur = sorted(c.duration_ms / 1000.0 for c in calls if c.duration_ms > 0)
    avg = (sum(dur) / len(dur)) if dur else None
    p99 = (dur[min(len(dur) - 1, max(0, round(len(dur) * 0.99) - 1))] if dur else None)
    return {
        "calls": len(calls),
        "input_tokens": input_tokens,
        "output_tokens": output_tokens,
        "cache_read_input_tokens": cache_read,
        "cache_creation_input_tokens": cache_creation,
        "duration_avg_s": round(avg, 3) if avg is not None else None,
        "duration_p99_s": round(p99, 3) if p99 is not None else None,
    }


def list_all(db: DBSession) -> list[dict]:
    """列出所有 Session 的树状结构，用于侧边栏导航。"""
    sessions = list_sessions(db)
    result = []
    for s in sessions:
        count = len(
            list(db.exec(select(AgentEvent).where(AgentEvent.session_id == s.id)))
        )
        result.append({**_session_payload(s), "event_count": count})
    return result


# ---------- payload helpers ----------

def _iso_utc(dt: datetime) -> str:
    """序列化 datetime 为 ISO 字符串，naive 值按 UTC 处理（保证前端能正确换算本地时区）。

    SQLite 不保存时区，读回的 datetime 会丢失 tzinfo；若不补回 UTC 标记，
    前端 new Date() 会把该值误当本地时间，导致时间偏移。
    """
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.isoformat()


def _session_payload(s: Session) -> dict:
    return {
        "id": s.id,
        "project_path": s.project_path,
        "prompt": s.prompt,
        "start_time": _iso_utc(s.start_time),
        "end_time": _iso_utc(s.end_time) if s.end_time else None,
        "status": s.status.value,
    }


def _agent_payload(a: Agent) -> dict:
    return {
        "id": a.id,
        "name": a.name,
        "emoji": a.emoji,
        "type": a.type,
    }


def _event_payload(e: AgentEvent) -> dict:
    return {
        "id": e.id,
        "session_id": e.session_id,
        "agent_id": e.agent_id,
        "timestamp": _iso_utc(e.timestamp),
        "type": e.type.value,
        "title": e.title,
        "detail": e.detail,
        "metadata": e.extra,
    }


def _llmcall_payload(c: LlmCall) -> dict:
    return {
        "id": c.id,
        "msg_id": c.msg_id,
        "session_id": c.session_id,
        "agent_id": c.agent_id,
        "timestamp": _iso_utc(c.timestamp),
        "model": c.model,
        "input_tokens": c.input_tokens,
        "output_tokens": c.output_tokens,
        "cache_read_input_tokens": c.cache_read_input_tokens,
        "cache_creation_input_tokens": c.cache_creation_input_tokens,
        "duration_ms": c.duration_ms,
    }
