"""Read-only API for active and historical synthetic threat events."""
from fastapi import APIRouter

from app.events.models import ThreatEventSnapshot
from app.simulation.engine import engine

router = APIRouter(prefix="/api/events", tags=["synthetic events"])


@router.get("", response_model=ThreatEventSnapshot)
def get_events() -> ThreatEventSnapshot:
    """Return the engine's current event snapshot without advancing simulation."""
    return engine.event_snapshot()
