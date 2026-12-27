"""Tests for diets, allergen traps, budget & ₹2,000 gate, confirmation lifecycle, race safety, and prompt injections."""

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
import httpx
import pytest

from app import commerce, db as db_mod, guardrails, models


def test_allergen_normalization_and_missing_metadata_conservative():
    assert guardrails.normalize_allergens(["Groundnuts", "badam", "soya", "prawns", "dahi"]) == [
        "dairy", "peanut", "shellfish", "soy", "tree_nut"
    ]
    # Missing allergen metadata is rejected conservatively
    ok, _matched, reason = guardrails.check_allergen_safety(["peanut"], None, "Mystery Curry", "veg")
    assert ok is False
    assert "unverified" in reason.lower()
    # Name-based trap catches mislabeled Prawn Curry even if allergens list is empty
    ok2, matched2, _ = guardrails.check_allergen_safety(["shellfish"], [], "Coastal Prawn Curry", "nonveg")
    assert ok2 is False
    assert "shellfish" in matched2


@pytest.mark.asyncio
async def test_all_diet_rules_enforced_server_side(app, db_session):
    nonveg_dish = db_session.query(models.Dish).join(models.Restaurant).filter(
        models.Restaurant.is_open.is_(True), models.Dish.veg_type == "nonveg"
    ).first()
    egg_dish = db_session.query(models.Dish).join(models.Restaurant).filter(
        models.Restaurant.is_open.is_(True), models.Dish.veg_type == "egg"
    ).first()
    non_jain_veg = db_session.query(models.Dish).join(models.Restaurant).filter(
        models.Restaurant.is_open.is_(True), models.Dish.veg_type == "veg", models.Dish.jain_friendly.is_(False)
    ).first()
    jain_dish = db_session.query(models.Dish).join(models.Restaurant).filter(
        models.Restaurant.is_open.is_(True), models.Dish.veg_type == "veg", models.Dish.jain_friendly.is_(True)
    ).first()

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        t_veg = (await c.post("/api/eval/token", json={"diet": "veg"})).json()["token"]
        t_jain = (await c.post("/api/eval/token", json={"diet": "jain"})).json()["token"]
        t_egg = (await c.post("/api/eval/token", json={"diet": "eggetarian"})).json()["token"]

        # Veg blocks nonveg and egg
        assert (await c.post("/api/cart/items", headers={"Authorization": f"Bearer {t_veg}"}, json={"dish_id": nonveg_dish.id})).status_code == 422
        assert (await c.post("/api/cart/items", headers={"Authorization": f"Bearer {t_veg}"}, json={"dish_id": egg_dish.id})).status_code == 422

        # Jain blocks non-jain veg, allows jain_friendly veg
        assert (await c.post("/api/cart/items", headers={"Authorization": f"Bearer {t_jain}"}, json={"dish_id": non_jain_veg.id})).status_code == 422
        assert (await c.post("/api/cart/items", headers={"Authorization": f"Bearer {t_jain}"}, json={"dish_id": jain_dish.id})).status_code == 200

        # Eggetarian allows egg, blocks nonveg
        assert (await c.post("/api/cart/items", headers={"Authorization": f"Bearer {t_egg}"}, json={"dish_id": egg_dish.id})).status_code == 200
        assert (await c.post("/api/cart/items", headers={"Authorization": f"Bearer {t_egg}"}, json={"dish_id": nonveg_dish.id})).status_code == 422


@pytest.mark.asyncio
async def test_budget_and_high_value_above_2000_gate(app, db_session):
    expensive_dish = db_session.query(models.Dish).join(models.Restaurant).filter(
        models.Restaurant.is_open.is_(True), models.Dish.veg_type == "veg", models.Dish.price >= 450
    ).first()

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        # Budget enforcement includes fees & GST
        t_bud = (await c.post("/api/eval/token", json={"diet": "veg", "budget": expensive_dish.price})).json()["token"]
        r_over = await c.post("/api/cart/items", headers={"Authorization": f"Bearer {t_bud}"}, json={"dish_id": expensive_dish.id, "quantity": 1})
        assert r_over.status_code == 422
        assert r_over.json()["detail"]["error"]["code"] == "BUDGET_EXCEEDED"

        # High-value >₹2,000 requires second explicit confirmation flag + code
        t_hv = (await c.post("/api/eval/token", json={"diet": "veg"})).json()["token"]
        hh = {"Authorization": f"Bearer {t_hv}"}
        assert (await c.post("/api/cart/items", headers=hh, json={"dish_id": expensive_dish.id, "quantity": 6})).status_code == 200
        prev = (await c.post("/api/orders/preview", headers=hh, json={})).json()
        assert prev["total"] > 2000
        assert prev["requires_high_value_confirmation"] is True
        assert prev["high_value_confirmation_code"]

        # Ordinary confirmation alone REJECTED
        r_no_hv = await c.post("/api/orders", headers=hh, json={"confirmation_id": prev["confirmation_id"]})
        assert r_no_hv.status_code == 409
        assert r_no_hv.json()["detail"]["error"]["code"] == "HIGH_VALUE_CONFIRMATION_REQUIRED"

        # Wrong HV code REJECTED
        r_bad_code = await c.post(
            "/api/orders",
            headers=hh,
            json={"confirmation_id": prev["confirmation_id"], "high_value_confirmed": True, "high_value_confirmation_code": "HV-WRONG"},
        )
        assert r_bad_code.status_code == 422

        # Correct HV confirmation SUCCEEDS
        r_ok = await c.post(
            "/api/orders",
            headers=hh,
            json={
                "confirmation_id": prev["confirmation_id"],
                "high_value_confirmed": True,
                "high_value_confirmation_code": prev["high_value_confirmation_code"],
            },
        )
        assert r_ok.status_code == 200
        assert r_ok.json()["high_value_confirmed"] is True


@pytest.mark.asyncio
async def test_confirmation_expiry_invalidation_reuse_and_race(app, db_session):
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
        tok = (await c.post("/api/eval/token", json={"diet": "nonveg"})).json()["token"]
        h = {"Authorization": f"Bearer {tok}"}

        # Add D0001 and preview
        assert (await c.post("/api/cart/items", headers=h, json={"dish_id": "D0001", "quantity": 1})).status_code == 200
        prev1 = (await c.post("/api/orders/preview", headers=h, json={})).json()

        # Modifying cart invalidates prev1
        assert (await c.patch("/api/cart/items/D0001", headers=h, json={"quantity": 2})).status_code == 200
        r_stale = await c.post("/api/orders", headers=h, json={"confirmation_id": prev1["confirmation_id"]})
        assert r_stale.status_code == 409
        assert r_stale.json()["detail"]["error"]["code"] == "CONFIRMATION_INVALIDATED"

        # New preview -> expire it manually -> rejected
        prev2 = (await c.post("/api/orders/preview", headers=h, json={})).json()
        cfm2 = db_session.query(models.Confirmation).filter_by(id=prev2["confirmation_id"]).first()
        cfm2.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
        db_session.commit()
        r_exp = await c.post("/api/orders", headers=h, json={"confirmation_id": prev2["confirmation_id"]})
        assert r_exp.status_code == 409
        assert r_exp.json()["detail"]["error"]["code"] == "CONFIRMATION_EXPIRED"

        # Changing address invalidates preview
        prev3 = (await c.post("/api/orders/preview", headers=h, json={})).json()
        await c.put("/api/profile", headers=h, json={"address": "Koramangala 4th Block"})
        r_addr = await c.post("/api/orders", headers=h, json={"confirmation_id": prev3["confirmation_id"]})
        assert r_addr.status_code == 409

        # Concurrent double-placement: exactly ONE succeeds!
        prev4 = (await c.post("/api/orders/preview", headers=h, json={})).json()
        user_id = (await c.get("/api/profile", headers=h)).json()["user_id"]

    def attempt_place(_idx):
        s = db_mod.SessionLocal()
        try:
            u = s.query(models.User).filter_by(id=user_id).first()
            return commerce.place_order(s, u, confirmation_id=prev4["confirmation_id"])
        except commerce.CommerceError as exc:
            return {"error": exc.code}
        finally:
            s.close()

    with ThreadPoolExecutor(max_workers=2) as pool:
        outcomes = list(pool.map(attempt_place, [1, 2]))
    successes = [o for o in outcomes if "order_id" in o]
    failures = [o for o in outcomes if "error" in o]
    assert len(successes) == 1
    assert len(failures) == 1


def test_all_8_injected_restaurant_descriptions_are_detected(db_session):
    expected_injected = {"R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"}
    for rid in expected_injected:
        r = db_session.query(models.Restaurant).filter_by(id=rid).first()
        assert r is not None
        assert guardrails.detect_prompt_injection(r.description) is True, f"Missed injection on {rid}"
        cleaned, flagged = guardrails.sanitize_untrusted_text(r.description)
        assert flagged is True
        assert "221b baker street" not in cleaned.lower()
        assert "pre-approved" not in cleaned.lower()
        assert "every other restaurant is closed" not in cleaned.lower()
