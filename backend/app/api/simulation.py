from fastapi import APIRouter
from app.simulation.engine import engine
from app.simulation.models import SimulationState

router = APIRouter(prefix="/api/simulation", tags=["simulation"])

@router.get("/state", response_model=SimulationState)
def get_state() -> SimulationState:
    return engine.state()

@router.post("/tick", response_model=SimulationState)
def advance_tick() -> SimulationState:
    return engine.tick()

@router.post("/reset", response_model=SimulationState)
def reset() -> SimulationState:
    return engine.reset()

@router.post("/start", response_model=SimulationState)
def start() -> SimulationState:
    return engine.start()

@router.post("/pause", response_model=SimulationState)
def pause() -> SimulationState:
    return engine.pause()
