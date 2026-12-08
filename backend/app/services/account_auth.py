"""Password accounts integrated with the existing user and Cookie session model."""

import asyncio
import hashlib
import hmac
import secrets
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User, UserCredential


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1)
    return f"scrypt${salt}${digest.hex()}"


def verify_password(password: str, encoded: str) -> bool:
    try:
        scheme, salt, expected = encoded.split("$")
        if scheme != "scrypt":
            return False
        actual = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1)
        return hmac.compare_digest(actual.hex(), expected)
    except (ValueError, TypeError):
        return False


async def register_account(session: AsyncSession, email: str, password: str, name: str) -> User:
    password_hash = await asyncio.to_thread(hash_password, password)
    user = User(id=uuid4(), display_name=name, is_mock_user=False)
    try:
        async with session.begin_nested():
            session.add(user)
            await session.flush()
            session.add(UserCredential(user_id=user.id, email=email, password_hash=password_hash))
            await session.flush()
    except IntegrityError as exc:
        raise HTTPException(status_code=409, detail="该邮箱已注册，请直接登录") from exc
    return user


async def authenticate_account(session: AsyncSession, email: str, password: str) -> User:
    credential = await session.scalar(select(UserCredential).where(UserCredential.email == email))
    # Hash even when an account does not exist to avoid a cheap account-existence oracle.
    encoded = credential.password_hash if credential else "scrypt$" + "0" * 32 + "$" + "0" * 128
    valid = await asyncio.to_thread(verify_password, password, encoded)
    if not credential or not valid:
        raise HTTPException(status_code=401, detail="邮箱或密码错误")
    user = await session.get(User, credential.user_id)
    if not user:
        raise HTTPException(status_code=401, detail="邮箱或密码错误")
    return user
