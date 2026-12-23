"""
Khối 5 — Standalone UTM Tactical Deconfliction Engine (FastAPI Application, Port 8002).

Run:
    uvicorn app.main:app --host 127.0.0.1 --port 8002 --reload
"""

from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse

from app.api.tactical_routes import router as tactical_router
from app.config import TacticalSettings

MONITOR_HTML_PATH = Path(__file__).resolve().parent / "static" / "monitor.html"

settings = TacticalSettings.from_env()

app = FastAPI(
    title="Da Nang UTM — Khối 5 Tactical Deconfliction Engine",
    description=(
        "Standalone tactical conflict detection (3D Cylindrical CPA + 3D NFZ), "
        "deterministic deconfliction solvers (Rule-Based Right-of-Way, 3D Velocity Obstacle, Hybrid), "
        "Safety Shield validator, and RL-ready plugin architecture."
    ),
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(tactical_router)


@app.get("/")
def read_root():
    return {
        "system": "Da Nang UTM — Khối 5 Standalone Tactical Deconfliction Service",
        "version": "2.0.0",
        "port": settings.port,
        "mode": "deterministic_algorithms",
        "monitor_url": "/monitor",
        "docs_url": "/docs",
        "api_prefix": "/api/tactical",
    }


@app.get("/monitor", response_class=HTMLResponse)
def tactical_monitor_ui():
    if MONITOR_HTML_PATH.is_file():
        return HTMLResponse(MONITOR_HTML_PATH.read_text(encoding="utf-8"))
    return HTMLResponse("<h1>Khối 5 Tactical Monitor UI not found</h1>", status_code=404)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host=settings.host, port=settings.port, reload=True)
