from typing import Literal
from pydantic import BaseModel, Field

class Point(BaseModel):
    x: int = Field(ge=0)
    y: int = Field(ge=0)

class WorldModel(BaseModel):
    width: int
    height: int
    terrain: list[list[Literal["sand", "dune", "rock"]]]
    terrain_movement_costs: dict[str, int]
    spice_fields: list[Point]
    settlements: list[Point]
    water_stations: list[Point]
    seed: int

class Harvester(BaseModel):
    x: int = Field(ge=0)
    y: int = Field(ge=0)
    water: int = Field(ge=0)
    max_water: int = Field(gt=0)

    @classmethod
    def model_validate_for_world(cls, value: dict, world: WorldModel) -> "Harvester":
        harvester = cls.model_validate(value)
        if harvester.x >= world.width or harvester.y >= world.height or world.terrain[harvester.y][harvester.x] == "rock" or harvester.water > harvester.max_water:
            raise ValueError("Harvester position or water is invalid for this world")
        return harvester

class SimulationState(BaseModel):
    world: WorldModel
    tick: int = Field(ge=0)
    status: Literal["running", "paused"]
    harvester: Harvester
