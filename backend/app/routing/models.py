"""Request and response models for deterministic route planning."""

from typing import Literal

from pydantic import BaseModel, Field

from app.simulation.models import Point


class RoutePlanRequest(BaseModel):
    spice_field_index: int = Field(ge=0)


class RouteRiskPoint(BaseModel):
    x: int = Field(ge=0)
    y: int = Field(ge=0)
    probability: float = Field(ge=0.0, le=1.0)


class RoutePlanResponse(BaseModel):
    status: Literal["success", "insufficient_water", "unreachable"]
    world_seed: int
    simulation_tick: int = Field(ge=0)
    start: Point
    destination: Point
    path: list[Point]
    steps: int = Field(ge=0)
    terrain_cost: float = Field(ge=0.0)
    risk_penalty: float = Field(ge=0.0)
    total_cost: float = Field(ge=0.0)
    estimated_water: int = Field(ge=0)
    available_water: int = Field(ge=0)
    minimum_required_water: int | None = Field(default=None, ge=0)
    path_risk: list[RouteRiskPoint]
    data_source: Literal["synthetic_simulation"] = "synthetic_simulation"
