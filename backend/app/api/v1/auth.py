"""Authentication API endpoints.

This module provides:
- Mock user login (for demo/testing)
- WeChat QR code login via WebSocket
- Current user info
"""

import logging
import re
from time import monotonic
from uuid import UUID
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status, Request
from fastapi.responses import Response, JSONResponse
from pydantic import BaseModel, ConfigDict, Field, field_validator
from cachetools import TTLCache
from sqlalchemy.ext.asyncio import AsyncSession

from app.infra.config import get_settings
from app.infra.database import get_async_session
from app.infra.security import create_access_token, verify_token
from app.infra.auth import get_current_user_optional
from app.crud import get_user, get_mock_users, get_user_by_channel_user_id
from app.models.user import User
from app.services.account_auth import register_account, authenticate_account


logger = logging.getLogger(__name__)


router = APIRouter(prefix="/auth", tags=["auth"])


# ============================================================================
# Request/Response Models
# ============================================================================


class MockLoginRequest(BaseModel):
    """Request for mock user login."""

    user_id: UUID


class PasswordLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        value = value.strip().lower()
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("请输入有效的邮箱地址")
        return value


class RegisterRequest(PasswordLoginRequest):
    password: str = Field(min_length=8, max_length=128)
    display_name: str = Field(min_length=1, max_length=64)

    @field_validator("display_name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("请输入姓名或昵称")
        return value


_auth_attempts: TTLCache = TTLCache(maxsize=10000, ttl=300, timer=monotonic)


def _limit_auth_attempts(request: Request) -> None:
    key = (request.client.host if request.client else "unknown", request.url.path)
    count = _auth_attempts.get(key, 0)
    if count >= 20:
        raise HTTPException(status_code=429, detail="操作过于频繁，请五分钟后重试", headers={"Retry-After": "300"})
    _auth_attempts[key] = count + 1


class UserResponse(BaseModel):
    """User info response."""

    model_config = ConfigDict(from_attributes=True)

    id: UUID
    display_name: str
    is_mock_user: bool


class AuthStatusResponse(BaseModel):
    """Authentication status response."""

    authenticated: bool
    user: UserResponse | None = None


# ============================================================================
# Helper Functions
# ============================================================================


def _create_auth_cookie_response(user: User) -> Response:
    """Create a response with JWT cookie set.

    Args:
        user: User instance

    Returns:
        Response with HTTP-only cookie set
    """
    settings = get_settings()

    # Create JWT token
    token = create_access_token(subject=str(user.id))

    # Build cookie response
    response = JSONResponse(content={"authenticated": True, "user": UserResponse.model_validate(user).model_dump(mode="json")})

    response.set_cookie(
        key=settings.JWT_COOKIE_NAME,
        value=token,
        httponly=True,
        secure=settings.JWT_COOKIE_SECURE,
        samesite=settings.JWT_COOKIE_SAMESITE,
        max_age=settings.JWT_ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
    )

    return response


# ============================================================================
# API Endpoints
# ============================================================================


@router.post("/register")
async def register(payload: RegisterRequest, request: Request, session: AsyncSession = Depends(get_async_session)) -> Response:
    _limit_auth_attempts(request)
    user = await register_account(session, payload.email, payload.password, payload.display_name)
    return _create_auth_cookie_response(user)


@router.post("/login")
async def password_login(payload: PasswordLoginRequest, request: Request, session: AsyncSession = Depends(get_async_session)) -> Response:
    _limit_auth_attempts(request)
    user = await authenticate_account(session, payload.email, payload.password)
    return _create_auth_cookie_response(user)


@router.get("/options")
async def auth_options() -> dict:
    return {"password_login": True, "registration": True, "demo_login": get_settings().is_dev, "wechat_login": True}


@router.get("/status", response_model=AuthStatusResponse)
async def get_auth_status(
    user: User | None = Depends(get_current_user_optional),
) -> AuthStatusResponse:
    """Get current authentication status.

    Checks if a valid JWT cookie is present and returns user info.
    """
    if user:
        return AuthStatusResponse(
            authenticated=True,
            user=UserResponse.model_validate(user),
        )
    return AuthStatusResponse(authenticated=False)


@router.get("/mock-users")
async def list_mock_users(
    session: AsyncSession = Depends(get_async_session),
) -> list[UserResponse]:
    """List all available mock users for demo login.

    Only available in dev mode.
    """
    settings = get_settings()
    if not settings.is_dev:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Mock login is only available in dev mode",
        )

    users = await get_mock_users(session)
    return [UserResponse.model_validate(u) for u in users]


@router.post("/mock-login")
async def mock_login(
    request: MockLoginRequest,
    session: AsyncSession = Depends(get_async_session),
) -> Response:
    """Login as a mock user (for demo/testing).

    Only available in dev mode.
    Sets an HTTP-only cookie with JWT token.
    """
    settings = get_settings()
    if not settings.is_dev:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Mock login is only available in dev mode",
        )

    # Find the mock user
    user = await get_user(session, request.user_id)
    if user is None or not user.is_mock_user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid mock user ID",
        )

    logger.info(f"Mock login successful: {user.display_name} ({user.id})")
    return _create_auth_cookie_response(user)


@router.post("/logout")
async def logout() -> Response:
    """Logout by clearing the auth cookie.

    Returns a response that clears the JWT cookie.
    """
    settings = get_settings()

    response = JSONResponse(content={"authenticated": False})

    response.delete_cookie(
        key=settings.JWT_COOKIE_NAME,
        path="/",
    )

    return response
