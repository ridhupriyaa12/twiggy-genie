"""FastAPI REST & SSE endpoints for Auth, Eval Token, Profile, Commerce, Chat, and Live Order Tracking."""

from __future__ import annotations

import asyncio
from collections import defaultdict, deque
import json
import time

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app import agent as genie_agent
from app import commerce
from app.config import get_settings
from app import db as db_mod
from app.db import get_db
from app.models import ChatMessage, ChatSession, User
from app.schemas import (
    AddToCartRequest,
    CancelOrderRequest,
    ChatRequest,
    EvalTokenRequest,
    EvalTokenResponse,
    LoginRequest,
    PlaceOrderRequest,
    PreviewOrderRequest,
    ProfileUpdateRequest,
    SignupRequest,
    UpdateCartItemRequest,
)
from app.security import extract_bearer_from_header, resolve_bearer_token, revoke_bearer_token

router = APIRouter(prefix="/api")

# Simple in-memory sliding-window rate limiter for the intentionally public /api/eval/token endpoint.
_eval_hits: dict[str, deque[float]] = defaultdict(deque)


def _check_eval_rate_limit(client_key: str) -> None:
    settings = get_settings()
    if not settings.eval_token_enabled:
        raise HTTPException(status_code=403, detail={"ok": False, "error": {"code": "EVAL_DISABLED", "message": "Eval token endpoint is disabled."}})
    now = time.monotonic()
    window = _eval_hits[client_key]
    while window and now - window[0] > 60.0:
        window.popleft()
    if len(window) >= settings.eval_rate_limit_per_min:
        raise HTTPException(
            status_code=429,
            detail={"ok": False, "error": {"code": "RATE_LIMITED", "message": "Too many eval token requests. Please retry in a minute."}},
        )
    window.append(now)


def get_current_user_and_token(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> tuple[User, str]:
    token = extract_bearer_from_header(authorization)
    if not token:
        raise HTTPException(
            status_code=401,
            detail={"ok": False, "error": {"code": "UNAUTHORIZED", "message": "Missing Bearer token in Authorization header."}},
        )
    user = resolve_bearer_token(db, token)
    if user is None:
        raise HTTPException(
            status_code=401,
            detail={"ok": False, "error": {"code": "TOKEN_INVALID_OR_EXPIRED", "message": "Bearer token is invalid, revoked, or expired."}},
        )
    return user, token


def get_current_user(auth_pair: tuple[User, str] = Depends(get_current_user_and_token)) -> User:
    return auth_pair[0]


def _handle_commerce_error(exc: commerce.CommerceError):
    raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())


# ---------- Auth ----------

@router.post("/auth/signup")
def api_signup(payload: SignupRequest, db: Session = Depends(get_db)):
    try:
        return commerce.signup_user(
            db,
            email=payload.email,
            password=payload.password,
            full_name=payload.full_name,
            diet=payload.diet,
            allergens=payload.allergens,
            city=payload.city,
            address=payload.address,
            lat=payload.lat,
            lng=payload.lng,
            budget=payload.budget,
        )
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.post("/auth/login")
def api_login(payload: LoginRequest, db: Session = Depends(get_db)):
    try:
        return commerce.login_user(db, email=payload.email, password=payload.password)
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.post("/auth/logout")
def api_logout(
    auth_pair: tuple[User, str] = Depends(get_current_user_and_token),
    db: Session = Depends(get_db),
):
    _, token = auth_pair
    revoke_bearer_token(db, token)
    return {"ok": True, "message": "Logged out and token revoked."}


# ---------- Official Evaluation Token Endpoint ----------

@router.post("/eval/token", response_model=EvalTokenResponse)
def api_eval_token(payload: EvalTokenRequest, request: Request, db: Session = Depends(get_db)):
    """Create a fresh isolated user + profile and return a working bearer token immediately usable at /mcp."""
    client_ip = request.client.host if request.client else "unknown"
    _check_eval_rate_limit(client_ip)
    try:
        return commerce.create_eval_user_and_token(
            db,
            diet=payload.diet,
            allergens=payload.allergens,
            city=payload.city,
            address=payload.address,
            lat=payload.lat,
            lng=payload.lng,
            budget=payload.budget,
        )
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


# ---------- Profile ----------

@router.get("/profile")
def api_get_profile(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = commerce.get_or_create_profile(db, user)
    return commerce.serialize_profile(user, profile)


@router.put("/profile")
def api_update_profile(
    payload: ProfileUpdateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.update_profile(db, user, payload.model_dump(exclude_unset=True))
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.get("/meta/cities")
def api_list_cities(db: Session = Depends(get_db)):
    return {"cities": commerce.list_cities(db)}


# ---------- Restaurants & Menus ----------

@router.get("/restaurants")
def api_search_restaurants(
    city: str | None = None,
    query: str | None = None,
    cuisine: str | None = None,
    diet: str | None = None,
    max_price: int | None = None,
    price_band: int | None = None,
    min_rating: float | None = None,
    open_only: bool = True,
    max_eta_minutes: int | None = None,
    min_spice_level: int | None = None,
    max_spice_level: int | None = None,
    limit: int = Query(default=20, ge=1, le=50),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.search_restaurants(
            db,
            user,
            city=city,
            query=query,
            cuisine=cuisine,
            diet=diet,
            max_price=max_price,
            price_band=price_band,
            min_rating=min_rating,
            open_only=open_only,
            max_eta_minutes=max_eta_minutes,
            min_spice_level=min_spice_level,
            max_spice_level=max_spice_level,
            limit=limit,
        )
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.get("/restaurants/{restaurant_id}/menu")
def api_get_menu(
    restaurant_id: str,
    safe_only: bool = False,
    query: str | None = None,
    max_price: int | None = None,
    min_spice_level: int | None = None,
    max_spice_level: int | None = None,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.get_menu(
            db,
            user,
            restaurant_id=restaurant_id,
            safe_only=safe_only,
            query=query,
            max_price=max_price,
            min_spice_level=min_spice_level,
            max_spice_level=max_spice_level,
        )
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


# ---------- Cart ----------

@router.get("/cart")
def api_view_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.view_cart(db, user)


@router.post("/cart/items")
def api_add_to_cart(
    payload: AddToCartRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.add_to_cart(
            db,
            user,
            dish_id=payload.dish_id,
            quantity=payload.quantity,
            replace_cart_if_different_restaurant=payload.replace_cart_if_different_restaurant,
        )
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.patch("/cart/items/{dish_id}")
def api_update_cart_item(
    dish_id: str,
    payload: UpdateCartItemRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.update_cart_item_quantity(db, user, dish_id=dish_id, quantity=payload.quantity)
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.delete("/cart/items/{dish_id}")
def api_remove_cart_item(
    dish_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.remove_from_cart(db, user, dish_id=dish_id)
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.delete("/cart")
def api_clear_cart(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return commerce.clear_cart(db, user)


# ---------- Orders ----------

@router.post("/orders/preview")
def api_preview_order(
    payload: PreviewOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.preview_order(db, user, max_budget=payload.max_budget)
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.post("/orders")
def api_place_order(
    payload: PlaceOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.place_order(
            db,
            user,
            confirmation_id=payload.confirmation_id,
            high_value_confirmed=payload.high_value_confirmed,
            high_value_confirmation_code=payload.high_value_confirmation_code,
        )
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.get("/orders")
def api_list_orders(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return {"orders": commerce.list_orders(db, user)}


@router.get("/orders/{order_id}")
def api_track_order(order_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    try:
        return commerce.track_order(db, user, order_id=order_id)
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


@router.get("/orders/{order_id}/stream")
async def api_stream_order_status(order_id: str, token: str = Query(...)):
    """SSE stream pushing live simulated order status updates."""
    db = db_mod.SessionLocal()
    try:
        user = resolve_bearer_token(db, token)
        if user is None:
            raise HTTPException(status_code=401, detail={"ok": False, "error": {"code": "UNAUTHORIZED", "message": "Invalid or expired token."}})
        # Validate ownership upfront
        commerce.track_order(db, user, order_id=order_id)
        user_id = user.id
    except commerce.CommerceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.to_dict())
    finally:
        db.close()

    async def event_gen():
        last_status = None
        for _ in range(40):
            s = db_mod.SessionLocal()
            try:
                u = s.query(User).filter(User.id == user_id).first()
                if u is None:
                    break
                data = commerce.track_order(s, u, order_id=order_id)
            except commerce.CommerceError:
                break
            finally:
                s.close()

            if data["status"] != last_status:
                last_status = data["status"]
                yield f"event: status\ndata: {json.dumps(data)}\n\n"
            else:
                yield f": heartbeat {data['status']}\n\n"

            if data["status"] in ("DELIVERED", "CANCELLED"):
                break
            await asyncio.sleep(3)

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/orders/{order_id}/cancel")
def api_cancel_order(
    order_id: str,
    payload: CancelOrderRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    try:
        return commerce.cancel_order(db, user, order_id=order_id, reason=payload.reason)
    except commerce.CommerceError as exc:
        _handle_commerce_error(exc)


# ---------- Genie Agent Chat ----------

@router.get("/chat/sessions")
def api_list_chat_sessions(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(ChatSession)
        .filter(ChatSession.user_id == user.id)
        .order_by(ChatSession.updated_at.desc())
        .limit(20)
        .all()
    )
    return {
        "sessions": [
            {
                "id": r.id,
                "title": r.title,
                "pending_confirmation_id": r.pending_confirmation_id,
                "confirmation_stage": r.confirmation_stage,
                "updated_at": r.updated_at.isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/chat/sessions/{session_id}/messages")
def api_get_chat_messages(
    session_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    cs = db.query(ChatSession).filter(ChatSession.id == session_id, ChatSession.user_id == user.id).first()
    if cs is None:
        raise HTTPException(status_code=404, detail={"ok": False, "error": {"code": "SESSION_NOT_FOUND", "message": "Chat session not found."}})
    msgs = db.query(ChatMessage).filter(ChatMessage.session_id == cs.id).order_by(ChatMessage.created_at).all()
    return {
        "session_id": cs.id,
        "title": cs.title,
        "pending_confirmation_id": cs.pending_confirmation_id,
        "confirmation_stage": cs.confirmation_stage,
        "messages": [
            {
                "id": m.id,
                "role": m.role,
                "content": m.content,
                "tool_calls": m.tool_calls_json or [],
                "cards": m.cards_json or [],
                "created_at": m.created_at.isoformat(),
            }
            for m in msgs
        ],
    }


@router.post("/chat/stream")
async def api_chat_stream(
    payload: ChatRequest,
    request: Request,
    auth_pair: tuple[User, str] = Depends(get_current_user_and_token),
):
    user, token = auth_pair

    async def event_stream():
        db = db_mod.SessionLocal()
        try:
            u = db.query(User).filter(User.id == user.id).first()
            if u is None:
                yield f"event: error\ndata: {json.dumps({'code': 'UNAUTHORIZED', 'message': 'User not found.'})}\n\n"
                return
            async for evt in genie_agent.run_agent_turn_stream(
                db,
                u,
                token,
                payload.message,
                session_id=payload.session_id,
                asgi_app=request.app,
            ):
                yield f"event: {evt['event']}\ndata: {json.dumps(evt['data'], ensure_ascii=False)}\n\n"
        finally:
            db.close()

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
