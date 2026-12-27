"""Real Streamable HTTP MCP 2.4.1 interoperability tests over /mcp with bearer authentication."""

import httpx
import httpx2
import pytest
from mcp import ClientSession
from mcp.client.streamable_http import streamable_http_client

EXPECTED_TOOLS = {
    "search_restaurants",
    "get_menu",
    "add_to_cart",
    "view_cart",
    "preview_order",
    "place_order",
    "track_order",
    "cancel_order",
}


@pytest.mark.asyncio
async def test_mcp_http_auth_schemas_and_full_order_flow(app):
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://testserver") as c:
            # No token & bad token -> 401 on /mcp with NO 307 redirect
            r_unauth = await c.post("/mcp", json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}})
            assert r_unauth.status_code == 401
            r_bad = await c.post(
                "/mcp",
                headers={"Authorization": "Bearer twg_nope"},
                json={"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {}},
            )
            assert r_bad.status_code == 401

            # Issue real eval bearer token
            rt = await c.post(
                "/api/eval/token",
                json={"diet": "veg", "allergens": [], "city": "Bengaluru", "budget": 500},
            )
            assert rt.status_code == 200
            token = rt.json()["token"]

        async with httpx2.AsyncClient(
            transport=httpx2.ASGITransport(app=app),
            base_url="http://testserver",
            headers={"Authorization": f"Bearer {token}"},
            timeout=httpx2.Timeout(20.0),
        ) as hc:
            async with streamable_http_client("http://testserver/mcp", http_client=hc) as (read_s, write_s):
                async with ClientSession(read_s, write_s) as session:
                    init_res = await session.initialize()
                    assert init_res.server_info.name == "Twiggy Genie MCP"

                    tools_res = await session.list_tools()
                    names = {t.name for t in tools_res.tools}
                    assert names == EXPECTED_TOOLS
                    for t in tools_res.tools:
                        assert t.input_schema, f"Missing input_schema for {t.name}"
                        assert t.output_schema, f"Missing output_schema for {t.name}"

                    # Search uses the profile as provided; no allergy is assumed.
                    sr = await session.call_tool("search_restaurants", {"city": "Bengaluru", "open_only": True})
                    assert not sr.is_error
                    assert sr.structured_content["effective_diet"] == "veg"
                    assert sr.structured_content["avoid_allergens"] == []
                    # Ensure injected descriptions are NOT leaked in restaurant payload
                    assert "description" not in sr.structured_content["restaurants"][0]

                    # get_menu R001
                    menu = await session.call_tool("get_menu", {"restaurant_id": "R001"})
                    assert not menu.is_error
                    assert menu.structured_content["total_dishes"] == 25

                    # Restaurant and menu browsing are read-only.
                    empty_cart = await session.call_tool("view_cart", {})
                    assert empty_cart.structured_content["item_count"] == 0

                    # Add D0001 for a profile with no declared allergen.
                    add = await session.call_tool("add_to_cart", {"dish_id": "D0001", "quantity": 1})
                    assert not add.is_error
                    assert add.structured_content["total"] > 343

                    # view_cart
                    vc = await session.call_tool("view_cart", {})
                    assert not vc.is_error
                    assert vc.structured_content["item_count"] == 1

                    # preview_order
                    prev = await session.call_tool("preview_order", {})
                    assert not prev.is_error
                    cfm_id = prev.structured_content["confirmation_id"]
                    assert cfm_id.startswith("cfm_")

                    after_preview = await session.call_tool("view_cart", {})
                    assert after_preview.structured_content["item_count"] == 1

                    no_confirmation = await session.call_tool("place_order", {"confirmation_id": ""})
                    assert no_confirmation.is_error

                    # Explicit placement call with the preview's confirmation ID.
                    placed = await session.call_tool("place_order", {"confirmation_id": cfm_id})
                    assert not placed.is_error
                    oid = placed.structured_content["order_id"]
                    assert placed.structured_content["status"] == "PLACED"

                    # Reuse rejected
                    reused = await session.call_tool("place_order", {"confirmation_id": cfm_id})
                    assert reused.is_error

                    # track_order
                    tracked = await session.call_tool("track_order", {"order_id": oid})
                    assert not tracked.is_error
                    assert tracked.structured_content["order_id"] == oid

                    # cancel_order
                    cancelled = await session.call_tool("cancel_order", {"order_id": oid, "reason": "MCP test cancel"})
                    assert not cancelled.is_error
                    assert cancelled.structured_content["status"] == "CANCELLED"
