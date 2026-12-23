"""FastAPI microservice entrypoint for standalone / Docker deployment."""
from __future__ import annotations

import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routers.analytics import router as analytics_router

app = FastAPI(
    title="PulseTrack AI Fitness Analytics Service",
    version="1.0.0",
)

_allowed_origins_env = os.environ.get(
    "AI_ALLOWED_ORIGINS",
    "http://127.0.0.1:5173,http://localhost:5173",
)
_allowed_origins = [
    origin.strip() for origin in _allowed_origins_env.split(",") if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Service-Token"],
)

app.include_router(analytics_router)
