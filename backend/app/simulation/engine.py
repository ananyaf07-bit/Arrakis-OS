from app.simulation.models import Harvester, SimulationState, WorldModel
from app.simulation.world import generate_world

SEED = 42
MAX_WATER = 100

class SimulationEngine:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> SimulationState:
        world = generate_world(SEED)
        position = next(( (x, y) for y, row in enumerate(world["terrain"]) for x, tile in enumerate(row) if tile != "rock"), None)
        if position is None:
            raise ValueError("Generated world has no traversable tile")
        world_model = WorldModel.model_validate(world)
        self._state = SimulationState(world=world_model, tick=0, status="paused", harvester=Harvester.model_validate_for_world({"x": position[0], "y": position[1], "water": MAX_WATER, "max_water": MAX_WATER}, world_model))
        return self.state()

    def state(self) -> SimulationState:
        return self._state.model_copy(deep=True)

    def start(self) -> SimulationState:
        self._state.status = "running"
        return self.state()

    def pause(self) -> SimulationState:
        self._state.status = "paused"
        return self.state()

    def tick(self) -> SimulationState:
        self._state.tick += 1
        return self.state()

engine = SimulationEngine()
