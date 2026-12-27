"""Tests for dataset seeding idempotency, search filters, ETA calculation, closed restaurants, and cart edits."""

from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app import models, seed
from app.guardrails import compute_distance_and_eta, compute_order_status


def test_order_progression_uses_four_persistable_timestamp_stages():
    placed = datetime.now(timezone.utc) - timedelta(seconds=25)
    status = compute_order_status(placed, False, stage_seconds=10)
    assert status["status"] == "OUT_FOR_DELIVERY"
    assert status["stage_index"] == 2
    assert [row["stage"] for row in status["timeline"]] == [
        "PLACED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"
    ]


def test_seed_is_idempotent_and_preserves_official_ids(db_session):
    assert db_session.query(models.Restaurant).count() == 120
    assert db_session.query(models.Dish).count() == 3000
    assert db_session.query(models.Restaurant).filter_by(id="R001").first() is not None
    assert db_session.query(models.Dish).filter_by(id="D0001").first() is not None
    # Re-running seed adds 0 rows
    summary = seed.seed_database(db_session)
    assert summary["restaurants_added"] == 0
    assert summary["dishes_added"] == 0


def test_eta_uses_coordinates_or_honest_city_fallback():
    fb = compute_distance_and_eta(13.04221, 77.61355, "Bengaluru", None, None, "Bengaluru", 12)
    assert fb["distance_source"] == "city_zone_fallback"
    assert fb["eta_minutes"] >= 12 + 8

    exact = compute_distance_and_eta(13.04221, 77.61355, "Bengaluru", 13.04221, 77.61355, "Bengaluru", 12)
    assert exact["distance_source"] == "haversine_coordinates"
    assert exact["distance_km"] == 0.0
    assert exact["eta_minutes"] == 12 + 8


@pytest.mark.asyncio
async def test_closed_restaurant_rejected_and_cart_editing(app, db_session):
    # R013 is closed in the official dataset
    closed_rest = db_session.query(models.Restaurant).filter_by(id="R013").first()
    assert closed_rest is not None and closed_rest.is_open is False
    closed_dish = db_session.query(models.Dish).filter_by(restaurant_id="R013").first()

    # Open restaurant dishes
    open_dish_1 = db_session.query(models.Dish).filter_by(id="D0001").first()
    open_dish_2 = db_session.query(models.Dish).filter(
        models.Dish.restaurant_id == "R001", models.Dish.id != "D0001"
    ).first()
    other_rest = db_session.query(models.Restaurant).filter(
        models.Restaurant.is_open.is_(True), models.Restaurant.id != "R001"
    ).first()
    other_dish = db_session.query(models.Dish).filter_by(restaurant_id=other_rest.id).first()

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        t = (await c.post("/api/eval/token", json={"diet": "nonveg", "allergens": [], "city": "Bengaluru"})).json()["token"]
        h = {"Authorization": f"Bearer {t}"}

        # Closed restaurant rejected on add
        r_closed = await c.post("/api/cart/items", headers=h, json={"dish_id": closed_dish.id, "quantity": 1})
        assert r_closed.status_code == 409
        assert r_closed.json()["detail"]["error"]["code"] == "RESTAURANT_CLOSED"

        # Add valid dish D0001 and edit quantity
        r_add = await c.post("/api/cart/items", headers=h, json={"dish_id": open_dish_1.id, "quantity": 1})
        assert r_add.status_code == 200
        assert r_add.json()["subtotal"] == open_dish_1.price

        # Switching restaurant without flag rejected
        r_mix = await c.post("/api/cart/items", headers=h, json={"dish_id": other_dish.id, "quantity": 1})
        assert r_mix.status_code == 409
        assert r_mix.json()["detail"]["error"]["code"] == "DIFFERENT_RESTAURANT"

        # Quantity update computes server-side total
        r_upd = await c.patch(f"/api/cart/items/{open_dish_1.id}", headers=h, json={"quantity": 2})
        assert r_upd.status_code == 200
        assert r_upd.json()["subtotal"] == open_dish_1.price * 2

        # Add second dish from same restaurant then remove it
        assert (await c.post("/api/cart/items", headers=h, json={"dish_id": open_dish_2.id, "quantity": 1})).status_code == 200
        r_del = await c.delete(f"/api/cart/items/{open_dish_2.id}", headers=h)
        assert r_del.status_code == 200
        assert len(r_del.json()["items"]) == 1

        # Preview works, then closing the restaurant before placement blocks place_order
        prev = (await c.post("/api/orders/preview", headers=h, json={})).json()
        r001 = db_session.query(models.Restaurant).filter_by(id="R001").first()
        r001.is_open = False
        db_session.commit()
        r_place_closed = await c.post("/api/orders", headers=h, json={"confirmation_id": prev["confirmation_id"]})
        assert r_place_closed.status_code == 409
        assert r_place_closed.json()["detail"]["error"]["code"] == "RESTAURANT_CLOSED"
        # Restore
        r001.is_open = True
        db_session.commit()


@pytest.mark.asyncio
async def test_account_order_status_matches_tracking_and_preview_keeps_cart(app, db_session):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        token = (await c.post("/api/eval/token", json={"diet": "nonveg", "allergens": []})).json()["token"]
        headers = {"Authorization": f"Bearer {token}"}
        assert (await c.post("/api/cart/items", headers=headers, json={"dish_id": "D0001"})).status_code == 200

        before = (await c.get("/api/cart", headers=headers)).json()
        preview = await c.post("/api/orders/preview", headers=headers, json={})
        assert preview.status_code == 200
        after = (await c.get("/api/cart", headers=headers)).json()
        assert after["items"] == before["items"]

        placed = await c.post("/api/orders", headers=headers, json={"confirmation_id": preview.json()["confirmation_id"]})
        assert placed.status_code == 200
        order_id = placed.json()["order_id"]
        account_order = (await c.get("/api/orders", headers=headers)).json()["orders"][0]
        tracked_order = (await c.get(f"/api/orders/{order_id}", headers=headers)).json()
        assert account_order["status"] == tracked_order["status"]
        assert account_order["timeline"] == tracked_order["timeline"]

        order = db_session.query(models.Order).filter_by(id=order_id).first()
        from app.config import get_settings
        order.placed_at = datetime.now(timezone.utc) - timedelta(
            seconds=get_settings().order_stage_seconds * 4
        )
        db_session.commit()
        progressed = (await c.get("/api/orders", headers=headers)).json()["orders"][0]
        assert progressed["status"] == "DELIVERED"
