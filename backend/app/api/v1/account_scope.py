"""Bind business API user scopes to the authenticated Cookie session."""

from uuid import UUID

from fastapi import Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.infra.auth import get_current_user
from app.infra.database import get_async_session
from app.models.book import UserBookShelf
from app.models.chat import Conversation
from app.models.user import User


async def authorize_account_scope(
    request: Request,
    user: User = Depends(get_current_user),
    session: AsyncSession = Depends(get_async_session),
) -> None:
    payload = None
    supplied_ids = [*request.query_params.getlist("user_id")]
    if "user_id" in request.path_params:
        supplied_ids.append(str(request.path_params["user_id"]))
    if request.method in {"POST", "PUT", "PATCH", "DELETE"}:
        body = await request.body()
        if body:
            try:
                payload = await request.json()
            except ValueError:
                payload = None
            if isinstance(payload, dict) and payload.get("user_id"):
                supplied_ids.append(str(payload["user_id"]))
    for supplied in supplied_ids:
        try:
            matches = UUID(supplied) == user.id
        except ValueError:
            matches = False
        if not matches:
            raise HTTPException(status_code=403, detail="无法访问其他用户的阅读空间")
    if "entry_id" in request.path_params:
        try:
            entry_id = UUID(str(request.path_params["entry_id"]))
        except ValueError:
            raise HTTPException(status_code=422, detail="无效的书架记录标识")
        entry = await session.get(UserBookShelf, entry_id)
        if entry is None or entry.user_id != user.id:
            raise HTTPException(status_code=404, detail="未找到书架记录")
    thread_id = request.path_params.get("thread_id")
    if isinstance(payload, dict):
        thread_id = payload.get("thread_id", thread_id)
    if thread_id:
        try:
            identifier = UUID(str(thread_id))
        except ValueError:
            raise HTTPException(status_code=422, detail="无效的对话标识")
        conversation = await session.get(Conversation, identifier)
        if conversation is not None and conversation.user_id != user.id:
            raise HTTPException(status_code=404, detail="未找到对话")
