"""Twiggy Genie FastAPI application entry point mounting both REST API and official /mcp server."""

from contextlib import asynccontextmanager
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api_routes import router as api_router
from app.config import get_settings
from app import db as db_mod
from app.mcp_server import build_mcp_app
from app.models import Dish, Restaurant
from app.seed import seed_database

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("twiggy_genie")


def create_app() -> FastAPI:
    settings = get_settings()
    mcp_server, mcp_starlette_app = build_mcp_app()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        db_mod.init_db()
        if settings.auto_seed:
            with db_mod.SessionLocal() as db:
                summary = seed_database(db)
                logger.info("Dataset seeded: %s", summary)

        async with mcp_server.session_manager.run():
            logger.info("Twiggy Genie started (MCP Streamable HTTP live at /mcp)")
            yield
        logger.info("Twiggy Genie shutting down")

    app = FastAPI(
        title="Twiggy Genie API & MCP Server",
        version=settings.app_version,
        description="Authenticated food-ordering Commerce API, official Streamable HTTP MCP server at /mcp, and streaming Genie AI agent.",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
        expose_headers=["Mcp-Session-Id", "MCP-Protocol-Version"],
    )

    app.include_router(api_router)

    @app.get("/")
    def root():
        return {
            "service": "Twiggy Genie",
            "status": "ok",
            "version": settings.app_version,
            "mcp_endpoint": "/mcp",
            "health": "/health",
            "eval_token_endpoint": "/api/eval/token",
            "docs": "/docs",
        }

    @app.get("/health")
    def health():
        with db_mod.SessionLocal() as db:
            rest_count = db.query(Restaurant).count()
            dish_count = db.query(Dish).count()
        return {
            "status": "ok",
            "service": "twiggy-genie",
            "version": settings.app_version,
            "restaurants": rest_count,
            "dishes": dish_count,
            "llm_configured": bool(settings.groq_api_key),
            "groq_model": settings.groq_model,
            "mcp_endpoint": "/mcp",
        }

    # Route /mcp and OAuth protected-resource metadata through the FULL mcp_starlette_app
    # ASGI stack so BearerAuthBackend + AuthContextMiddleware execute with NO 307 redirect.
    from starlette.routing import Route

    app.router.routes.append(
        Route("/mcp", endpoint=mcp_starlette_app, methods=["GET", "POST", "DELETE", "OPTIONS"])
    )
    app.router.routes.append(
        Route(
            "/.well-known/oauth-protected-resource/mcp",
            endpoint=mcp_starlette_app,
            methods=["GET", "HEAD", "OPTIONS"],
        )
    )
    return app


app = create_app()
