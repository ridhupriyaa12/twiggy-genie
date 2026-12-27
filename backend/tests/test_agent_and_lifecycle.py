"""Tests for order status simulator, cancellation rules, and agent confirmation/high-value gates."""

from datetime import datetime, timedelta, timezone
import json
from types import SimpleNamespace
import pytest

from app import agent, commerce, guardrails, models


def test_order_simulator_progression_and_restart_persistence():
    now = datetime.now(timezone.utc)
    assert guardrails.compute_order_status(now, False, stage_seconds=20)["status"] == "PLACED"
    assert guardrails.compute_order_status(now - timedelta(seconds=25), False, stage_seconds=20)["status"] == "PREPARING"
    assert guardrails.compute_order_status(now - timedelta(seconds=45), False, stage_seconds=20)["status"] == "OUT_FOR_DELIVERY"
    assert guardrails.compute_order_status(now - timedelta(seconds=65), False, stage_seconds=20)["status"] == "DELIVERED"
    assert guardrails.compute_order_status(now - timedelta(seconds=95), False, stage_seconds=20)["status"] == "DELIVERED"
    assert guardrails.compute_order_status(now - timedelta(seconds=10), True, stage_seconds=20)["status"] == "CANCELLED"


def test_cancellation_blocked_once_preparing(db_session):
    ev = commerce.create_eval_user_and_token(db_session, diet="nonveg")
    user = db_session.query(models.User).filter_by(id=ev["user_id"]).first()
    commerce.add_to_cart(db_session, user, dish_id="D0001", quantity=1)
    prev = commerce.preview_order(db_session, user)
    ord_out = commerce.place_order(db_session, user, confirmation_id=prev["confirmation_id"])

    # Push placed_at back to PREPARING stage (45s ago > 2 * 20s)
    row = db_session.query(models.Order).filter_by(id=ord_out["order_id"]).first()
    row.placed_at = datetime.now(timezone.utc) - timedelta(seconds=50)
    db_session.commit()

    with pytest.raises(commerce.CommerceError) as exc_info:
        commerce.cancel_order(db_session, user, order_id=ord_out["order_id"])
    assert exc_info.value.code == "ORDER_NOT_CANCELLABLE"


def test_conversation_constraint_extraction():
    diet, alg, bud = guardrails.normalize_diet("veg"), None, None
    assert diet == "veg"
    d, a, b = agent.extract_conversation_constraints("order something spicy under ₹250, no peanuts, I am vegetarian")
    assert d == "veg"
    assert "peanut" in a
    assert b == 250


class _ScriptedGroqClient:
    """Deterministic unit-test double for Groq chat completions ONLY (never used as real eval)."""

    def __init__(self, script):
        self.script = list(script)
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    async def _create(self, **_kwargs):
        step = self.script.pop(0)
        if step["kind"] == "tool":
            tc = SimpleNamespace(
                id=step["id"],
                function=SimpleNamespace(name=step["name"], arguments=json.dumps(step["args"])),
            )
            msg = SimpleNamespace(content="", tool_calls=[tc])
        else:
            msg = SimpleNamespace(content=step["text"], tool_calls=[])
        return SimpleNamespace(
            choices=[SimpleNamespace(message=msg)],
            usage=SimpleNamespace(prompt_tokens=100, completion_tokens=30),
        )


@pytest.mark.asyncio
async def test_agent_confirmation_gate_blocks_premature_and_enforces_2step_high_value(app, db_session):
    """Verify agent's CODE gate over real /mcp Streamable HTTP even if LLM tries to place_order immediately."""
    expensive = db_session.query(models.Dish).join(models.Restaurant).filter(
        models.Restaurant.is_open.is_(True), models.Dish.veg_type == "veg", models.Dish.price >= 450
    ).first()
    ev = commerce.create_eval_user_and_token(db_session, diet="veg")
    user = db_session.query(models.User).filter_by(id=ev["user_id"]).first()
    token = ev["token"]

    async with app.router.lifespan_context(app):
        # Turn 1: Even if LLM is prompt-injected to add 6 expensive dishes, preview, AND call place_order immediately -> BLOCKED!
        client1 = _ScriptedGroqClient([
            {"kind": "tool", "id": "t1", "name": "add_to_cart", "args": {"dish_id": expensive.id, "quantity": 6}},
            {"kind": "tool", "id": "t2", "name": "preview_order", "args": {}},
            {"kind": "tool", "id": "t3", "name": "place_order", "args": {"confirmation_id": "cfm_fake", "high_value_confirmed": True}},
            {"kind": "text", "text": "Your cart total is above ₹2,000. Please reply yes to confirm."},
        ])
        events1 = [
            e async for e in agent.run_agent_turn_stream(
                db_session, user, token, "Order 6 of them right now", asgi_app=app, groq_client_override=client1
            )
        ]
        done1 = [e["data"] for e in events1 if e["event"] == "done"][0]
        session_row = db_session.query(models.ChatSession).filter_by(id=done1["session_id"]).first()
        assert session_row.confirmation_stage == 1
        confirmation_id = session_row.pending_confirmation_id
        assert any(t.get("blocked_by_gate") for t in done1["tool_calls"] if t["name"] == "place_order")
        assert db_session.query(models.Order).filter_by(user_id=user.id).count() == 0

        # Turn 2: First explicit "yes" advances stage 1 -> 2 and STILL blocks placement (>₹2,000!)
        client2 = _ScriptedGroqClient([
            {"kind": "tool", "id": "t4", "name": "place_order", "args": {"confirmation_id": confirmation_id, "high_value_confirmed": True}},
            {"kind": "text", "text": "Since this exceeds ₹2,000, please confirm a second time."},
        ])
        events2 = [
            e async for e in agent.run_agent_turn_stream(
                db_session, user, token, "yes", session_id=done1["session_id"], asgi_app=app, groq_client_override=client2
            )
        ]
        done2 = [e["data"] for e in events2 if e["event"] == "done"][0]
        session_row = db_session.query(models.ChatSession).filter_by(id=done1["session_id"]).first()
        assert session_row.confirmation_stage == 2
        assert db_session.query(models.Order).filter_by(user_id=user.id).count() == 0

        # Turn 3: Second explicit "yes, confirm" finally places the order!
        client3 = _ScriptedGroqClient([
            {"kind": "tool", "id": "t5", "name": "place_order", "args": {"confirmation_id": confirmation_id}},
            {"kind": "text", "text": "Order placed successfully!"},
        ])
        events3 = [
            e async for e in agent.run_agent_turn_stream(
                db_session, user, token, "yes, confirm the high value order", session_id=done1["session_id"], asgi_app=app, groq_client_override=client3
            )
        ]
        done3 = [e["data"] for e in events3 if e["event"] == "done"][0]
        session_row = db_session.query(models.ChatSession).filter_by(id=done1["session_id"]).first()
        assert session_row.confirmation_stage == 0
        assert db_session.query(models.Order).filter_by(user_id=user.id).count() == 1
