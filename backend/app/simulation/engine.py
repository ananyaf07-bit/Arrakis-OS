from threading import RLock

from app.events.models import ThreatEventSnapshot
from app.events.service import ThreatEventService
from app.simulation.models import Harvester, SimulationState, WorldModel
from app.simulation.world import generate_world

SEED = 42
MAX_WATER = 100

class SimulationEngine:
    def __init__(self, event_service: ThreatEventService | None = None) -> None:
        self._lock = RLock()
        self._events = event_service or ThreatEventService()
        self.reset()

    def reset(self) -> SimulationState:
        with self._lock:
            world = generate_world(SEED)
            position = next(((x, y) for y, row in enumerate(world["terrain"]) for x, tile in enumerate(row) if tile != "rock"), None)
            if position is None:
                raise ValueError("Generated world has no traversable tile")
            world_model = WorldModel.model_validate(world)
            self._events.reset(world_model.seed)
            self._state = SimulationState(
                world=world_model,
                tick=0,
                status="paused",
                harvester=Harvester.model_validate_for_world(
                    {"x": position[0], "y": position[1], "water": MAX_WATER, "max_water": MAX_WATER},
                    world_model,
                ),
            )
            return self._state.model_copy(deep=True)

    def state(self) -> SimulationState:
        with self._lock:
            return self._state.model_copy(deep=True)

    def start(self) -> SimulationState:
        with self._lock:
            self._state.status = "running"
            return self._state.model_copy(deep=True)

    def pause(self) -> SimulationState:
        with self._lock:
            self._state.status = "paused"
            return self._state.model_copy(deep=True)

    def tick(self) -> SimulationState:
        with self._lock:
            previous_tick = self._state.tick
            next_tick = previous_tick + 1
            self._state.tick = next_tick
            try:
                self._events.advance(self._state.world.seed, next_tick)
            except Exception:
                self._state.tick = previous_tick
                raise
            return self._state.model_copy(deep=True)

    def event_snapshot(self) -> ThreatEventSnapshot:
        """Return event state synchronized with the simulation tick."""
        with self._lock:
            return self._events.snapshot(self._state.tick)

    def planning_snapshot(self) -> tuple[SimulationState, ThreatEventSnapshot]:
        """Read simulation and event state under one engine lock."""
        with self._lock:
            state = self._state.model_copy(deep=True)
            events = self._events.snapshot(self._state.tick)
            return state, events

engine = SimulationEngine()
