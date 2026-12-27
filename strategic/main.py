"""
Khối 3 — Standalone Strategic 4D Conflict Detection & Resolution Service (Port 8003).

Run:
    uvicorn strategic.main:app --host 127.0.0.1 --port 8003 --reload
"""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .engine import evaluate_strategic_check
from .schemas import StrategicCheckRequest, StrategicCheckResponse

app = FastAPI(
    title="Da Nang UTM — Khối 3 Strategic 4D Deconfliction Engine",
    description="Pre-flight 4D spatiotemporal conflict detection and deterministic resolution (Port 8003).",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    return {
        "service": "utm-strategic",
        "role": "Khối 3 — Strategic 4D Pre-flight Deconfliction (Port 8003)",
        "docs_url": "/docs",
        "health_url": "/api/strategic/health",
    }


@app.get("/api/strategic/health")
def health():
    return {"status": "ok", "service": "utm-strategic", "version": "1.0.0"}


@app.post("/api/strategic/check", response_model=StrategicCheckResponse)
def check_strategic_4d(req: StrategicCheckRequest) -> StrategicCheckResponse:
    return evaluate_strategic_check(req)
