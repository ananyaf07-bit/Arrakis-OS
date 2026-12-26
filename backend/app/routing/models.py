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


class RerouteRequest(BaseModel):
    spice_field_index: int
    destination: Point
    world_seed: int
    simulation_tick: int = Field(ge=0)
    start: Point
    available_water: int = Field(ge=0)
    original_path: list[Point] = Field(min_length=1)


class RouteMetrics(BaseModel):
    path: list[Point]
    steps: int = Field(ge=0)
    terrain_cost: float = Field(ge=0.0)
    risk_penalty: float = Field(ge=0.0)
    total_cost: float = Field(ge=0.0)
    estimated_water: int = Field(ge=0)
    event_exposure: int = Field(ge=0)


class RerouteResponse(BaseModel):
    outcome: Literal["rerouted", "no_safer_route", "insufficient_water", "unreachable", "no_relevant_event"]
    reason: Literal[
        "safer_event_exposure_route_found",
        "no_feasible_route_with_lower_event_exposure",
        "insufficient_water_for_any_route",
        "destination_unreachable",
        "no_active_event_within_relevance_radius",
    ]
    world_seed: int
    simulation_tick: int = Field(ge=0)
    start: Point
    destination: Point
    available_water: int = Field(ge=0)
    triggering_event_ids: list[str]
    original_route: RouteMetrics
    revised_route: RouteMetrics | None
    data_source: Literal["synthetic_simulation"] = "synthetic_simulation"
