"""ClaudeCode Live Timeline 后端应用。

提供 Session 管理、Event 上报、Timeline 查询与 WebSocket 实时推送。
"""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import (Depends, FastAPI, HTTPException, WebSocket,
                     WebSocketDisconnect)
from fastapi.middleware.cors import CORSMiddleware
from sqlmodel import Session as DBSession

from . import db as store
from .models import EventType, SessionStatus
from .watcher import timeout_loop, transcript_loop, start_socket_server
from .ws_manager import manager


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """启动时拉起旁路观察者：socket server（hook 通道）+ transcript 兜底循环
    + 僵尸会话超时收尾循环。

    观察者与 uvicorn 同进程，确保广播能到达已连接的 WebSocket 客户端，
    且与 Claude Code 完全解耦（hook 恒 exit 0、只读 transcript）。
    """
    server = await start_socket_server()
    t_loop = asyncio.create_task(transcript_loop())
    to_loop = asyncio.create_task(timeout_loop())
    try:
        yield
    finally:
        t_loop.cancel()
        to_loop.cancel()
        if server is not None:
            server.close()


app = FastAPI(title="ClaudeCode Live Timeline", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def get_db():
    with DBSession(store.engine) as session:
        yield session


DbDep = Annotated[DBSession, Depends(get_db)]


@app.get("/api/health")
def health():
    return {"status": "ok"}


@app.post("/api/session")
def create_session(payload: dict, db: DbDep):
    """创建一次 Session（PRD 15.1）。payload: {project_path, prompt}"""
    project_path = payload.get("project_path") or "."
    prompt = payload.get("prompt") or ""
    session = store.create_session(db, project_path, prompt)
    return {"id": session.id, "status": session.status.value}


@app.delete("/api/session/{session_id}")
def delete_session(session_id: str, db: DbDep):
    """删除 Session（含其下全部数据）。"""
    session = store.get_session(db, session_id)
    if session is None:
        raise HTTPException(404, "session not found")
    store.delete_session(db, session_id)
    return {"status": "deleted"}


@app.post("/api/session/{session_id}/end")
def end_session(session_id: str, db: DbDep):
    session = store.get_session(db, session_id)
    if session is None:
        raise HTTPException(404, "session not found")
    store.end_session(db, session_id, SessionStatus.COMPLETED)
    return {"status": "completed"}


@app.post("/api/events")
async def create_event(payload: dict, db: DbDep):
    """上报 Event（PRD 15.2）。payload: {session_id, agent, type, title, detail}"""
    session_id = payload.get("session_id")
    if not session_id:
        raise HTTPException(400, "session_id required")
    session = store.get_session(db, session_id)
    if session is None:
        raise HTTPException(404, "session not found")

    try:
        etype = EventType(payload.get("type", "MESSAGE"))
    except ValueError:
        raise HTTPException(400, f"unknown type: {payload.get('type')}")

    agent_id = payload.get("agent", "claude")
    store.get_or_create_agent(db, agent_id, name=payload.get("agent_name", agent_id))

    event = store.add_event(
        db,
        session_id=session_id,
        agent_id=agent_id,
        type_=etype,
        title=payload.get("title", ""),
        detail=payload.get("detail", ""),
        metadata_=payload.get("metadata"),
    )
    await _broadcast_event(session_id, event)
    return {"id": event.id}


@app.get("/api/sessions")
def list_sessions(db: DbDep):
    return store.list_all(db)


@app.get("/api/agents")
def list_agents(db: DbDep):
    return store.list_agents(db)


@app.get("/api/session/{session_id}/timeline")
def get_timeline(session_id: str, db: DbDep):
    """获取 Timeline（PRD 15.3）。"""
    timeline = store.get_timeline(db, session_id)
    if timeline is None:
        raise HTTPException(404, "session not found")
    return timeline


@app.websocket("/ws/session/{session_id}")
async def ws_session(websocket: WebSocket, session_id: str):
    """WebSocket 实时推送（PRD 15.4）。"""
    await manager.connect(session_id, websocket)
    try:
        while True:
            # 客户端发送空消息当作心跳 / 或 "ping"
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(session_id, websocket)


async def _broadcast_event(session_id: str, event) -> None:
    from .db import _event_payload
    payload = {
        "type": "event",
        "data": _event_payload(event),
    }
    await manager.broadcast(session_id, payload)
