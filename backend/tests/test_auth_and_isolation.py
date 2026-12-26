"""Tests for signup, login, token revocation/expiry, /api/eval/token, and strict user isolation."""

from datetime import datetime, timedelta, timezone
import httpx
import pytest

from app import models, security


@pytest.mark.asyncio
async def test_signup_login_logout_and_invalid_tokens(app, db_session):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        # Signup
        r = await c.post(
            "/api/auth/signup",
            json={
                "email": "alice@example.com",
                "password": "password123",
                "full_name": "Alice",
                "diet": "veg",
                "allergens": ["peanuts", "Groundnut"],
                "city": "Bengaluru",
                "address": "Indiranagar",
                "budget": 500,
            },
        )
        assert r.status_code == 200, r.text
        data = r.json()
        token = data["token"]
        assert data["profile"]["allergens"] == ["peanut"]

        # Duplicate email rejected
        r_dup = await c.post("/api/auth/signup", json={"email": "alice@example.com", "password": "password123"})
        assert r_dup.status_code == 409

        # Wrong password rejected
        r_bad_pw = await c.post("/api/auth/login", json={"email": "alice@example.com", "password": "wrong"})
        assert r_bad_pw.status_code == 401

        # Valid login works
        r_login = await c.post("/api/auth/login", json={"email": "alice@example.com", "password": "password123"})
        assert r_login.status_code == 200
        tok2 = r_login.json()["token"]

        # Missing & bad bearer rejected
        assert (await c.get("/api/profile")).status_code == 401
        assert (await c.get("/api/profile", headers={"Authorization": "Bearer twg_invalid"})).status_code == 401

        # Valid profile fetch
        rp = await c.get("/api/profile", headers={"Authorization": f"Bearer {token}"})
        assert rp.status_code == 200
        assert rp.json()["diet"] == "veg"

        # Logout revokes token
        assert (await c.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})).status_code == 200
        assert (await c.get("/api/profile", headers={"Authorization": f"Bearer {token}"})).status_code == 401

        # Expire tok2 directly in DB and verify rejection
        tok_row = db_session.query(models.AuthToken).filter(
            models.AuthToken.token_hash == security.hash_token(tok2)
        ).first()
        tok_row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
        db_session.commit()
        assert (await c.get("/api/profile", headers={"Authorization": f"Bearer {tok2}"})).status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize("diet", ["veg", "jain", "eggetarian", "nonveg"])
async def test_eval_token_supports_all_four_diets(app, diet):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        r = await c.post(
            "/api/eval/token",
            json={"diet": diet, "allergens": ["peanut"], "city": "Bengaluru", "budget": 500},
        )
        assert r.status_code == 200, r.text
        body = r.json()
        assert "token" in body and body["token"].startswith("twg_")
        assert body["profile"]["diet"] == diet
        assert body["profile"]["is_eval"] is True


@pytest.mark.asyncio
async def test_cross_user_isolation_cart_confirmation_and_orders(app):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        t1 = (await c.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Bengaluru"})).json()["token"]
        t2 = (await c.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Bengaluru"})).json()["token"]
        h1 = {"Authorization": f"Bearer {t1}"}
        h2 = {"Authorization": f"Bearer {t2}"}

        # User 1 adds D0001 and previews
        assert (await c.post("/api/cart/items", headers=h1, json={"dish_id": "D0001", "quantity": 1})).status_code == 200
        prev = (await c.post("/api/orders/preview", headers=h1, json={})).json()
        cfm_id = prev["confirmation_id"]

        # User 2 cart is empty
        assert (await c.get("/api/cart", headers=h2)).json()["empty"] is True

        # User 2 CANNOT place User 1's confirmation
        r_cross = await c.post("/api/orders", headers=h2, json={"confirmation_id": cfm_id})
        assert r_cross.status_code == 403

        # User 1 places order
        ord_res = await c.post("/api/orders", headers=h1, json={"confirmation_id": cfm_id})
        assert ord_res.status_code == 200
        oid = ord_res.json()["order_id"]

        # User 2 CANNOT track or cancel User 1's order
        assert (await c.get(f"/api/orders/{oid}", headers=h2)).status_code == 403
        assert (await c.post(f"/api/orders/{oid}/cancel", headers=h2, json={})).status_code == 403
