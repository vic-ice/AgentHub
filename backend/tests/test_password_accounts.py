"""Regression coverage for Cookie login and authenticated resource ownership."""

import unittest
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.api.v1.auth import router, _auth_attempts, RegisterRequest
from app.api.v1.account_scope import authorize_account_scope
from app.infra.database import get_async_session
from app.models.user import User
from app.services.account_auth import hash_password, verify_password


class PasswordAccountTests(unittest.TestCase):
    def setUp(self):
        _auth_attempts.clear()
        self.user = User(id=uuid4(), display_name="测试读者", is_mock_user=False)
        self.session = AsyncMock()
        app = FastAPI()
        app.include_router(router)

        async def session_override():
            yield self.session

        app.dependency_overrides[get_async_session] = session_override

        @app.get("/protected/{user_id}", dependencies=[Depends(authorize_account_scope)])
        async def protected(user_id: str):
            return {"user_id": user_id}

        @app.patch("/shelf/{entry_id}", dependencies=[Depends(authorize_account_scope)])
        async def shelf(entry_id: str):
            return {"id": entry_id}

        @app.post("/turn", dependencies=[Depends(authorize_account_scope)])
        async def turn():
            return {"ok": True}

        self.client = TestClient(app)
        self.user_lookup = patch("app.infra.auth.get_user", new=AsyncMock(return_value=self.user))
        self.user_lookup.start()
        self.addCleanup(self.user_lookup.stop)

    def login(self):
        with patch("app.api.v1.auth.authenticate_account", new=AsyncMock(return_value=self.user)):
            return self.client.post("/auth/login", json={"email": "reader@example.com", "password": "test-password"})

    def test_password_salted_hash_and_verification(self):
        first = hash_password("正确的密码123")
        self.assertNotEqual(first, hash_password("正确的密码123"))
        self.assertTrue(verify_password("正确的密码123", first))
        self.assertFalse(verify_password("错误的密码123", first))
        self.assertFalse(verify_password("anything", "invalid"))

    def test_registration_normalizes_identity_and_rejects_short_password(self):
        account = RegisterRequest(email="Reader@Example.com", password="abcdefgh", display_name="  读者  ")
        self.assertEqual(account.email, "reader@example.com")
        self.assertEqual(account.display_name, "读者")
        self.assertEqual(self.client.post("/auth/register", json={"email": "reader@example.com", "password": "short", "display_name": "读者"}).status_code, 422)

    def test_login_sets_httponly_cookie_and_restores_status(self):
        response = self.login()
        self.assertEqual(response.status_code, 200)
        self.assertIn("httponly", response.headers["set-cookie"].lower())
        self.assertTrue(self.client.get("/auth/status").json()["authenticated"])

    def test_anonymous_and_other_user_scopes_are_rejected(self):
        self.assertEqual(self.client.get(f"/protected/{self.user.id}").status_code, 401)
        self.login()
        self.assertEqual(self.client.get(f"/protected/{self.user.id}").status_code, 200)
        self.assertEqual(self.client.get(f"/protected/{uuid4()}").status_code, 403)
        self.assertEqual(self.client.get(f"/protected/{self.user.id}?user_id={uuid4()}").status_code, 403)

    def test_book_ownership_checked_before_update(self):
        self.login()
        self.session.get.return_value = type("Entry", (), {"user_id": uuid4()})()
        self.assertEqual(self.client.patch(f"/shelf/{uuid4()}").status_code, 404)
        self.session.get.return_value = type("Entry", (), {"user_id": self.user.id})()
        self.assertEqual(self.client.patch(f"/shelf/{uuid4()}").status_code, 200)

    def test_logout_clears_cookie(self):
        self.login()
        self.assertEqual(self.client.post("/auth/logout").status_code, 200)
        self.assertFalse(self.client.get("/auth/status").json()["authenticated"])

    def test_login_attempt_limit(self):
        for _ in range(20):
            self.assertEqual(self.login().status_code, 200)
        self.assertEqual(self.login().status_code, 429)

    def test_other_accounts_conversation_cannot_be_submitted(self):
        self.login()
        thread_id = uuid4()
        self.session.get.return_value = type("Conversation", (), {"user_id": uuid4()})()
        response = self.client.post("/turn", json={"user_id": str(self.user.id), "thread_id": str(thread_id)})
        self.assertEqual(response.status_code, 404)
        self.session.get.return_value = None
        response = self.client.post("/turn", json={"user_id": str(self.user.id), "thread_id": str(thread_id)})
        self.assertEqual(response.status_code, 200)
