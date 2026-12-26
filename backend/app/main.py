"""FastAPI entry point for the ArrakisOS desert simulation."""
import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.simulation.world import generate_world
from app.api.simulation import router as simulation_router
from app.api.risk import router as risk_router
from app.api.events import router as events_router
from app.api.routes import router as routes_router

LOCAL_DEVELOPMENT_ORIGINS = ("http://localhost:5173", "http://127.0.0.1:5173")


def get_cors_origins(configured_origins: str | None = None) -> list[str]:
    """Keep local development origins and append explicit deployed origins."""
    raw_origins = os.environ.get("CORS_ORIGINS", "") if configured_origins is None else configured_origins
    extra_origins = [origin.strip().rstrip("/") for origin in raw_origins.split(",") if origin.strip()]
    return list(dict.fromkeys((*LOCAL_DEVELOPMENT_ORIGINS, *extra_origins)))


app = FastAPI(title="ArrakisOS API", description="Desert environmental simulation API")
app.add_middleware(CORSMiddleware, allow_origins=get_cors_origins(), allow_credentials=True, allow_methods=["*"], allow_headers=["*"])
app.include_router(simulation_router)
app.include_router(risk_router)
app.include_router(events_router)
app.include_router(routes_router)

@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "healthy", "application": "ArrakisOS"}

@app.get("/api/world")
def world(seed: int = 42) -> dict:
    return generate_world(seed)
