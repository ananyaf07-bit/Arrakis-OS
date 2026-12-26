"""Read-only route planning endpoint for the current simulation snapshot."""

from fastapi import APIRouter, HTTPException

from app.risk_prediction import predict_risk_grid
from app.routing.astar import event_exposure, find_route, find_safer_route
from app.routing.models import (
    RerouteRequest, RerouteResponse, RouteMetrics, RoutePlanRequest,
    RoutePlanResponse, RouteRiskPoint,
)
from app.simulation.engine import engine
from app.simulation.models import Point

router = APIRouter(prefix="/api/routes", tags=["routing"])


def _metrics(world, path, risk_grid, events) -> RouteMetrics:
    from app.routing.astar import TERRAIN_COSTS, RISK_WEIGHT

    terrain_cost = sum(TERRAIN_COSTS[world.terrain[p.y][p.x]] for p in path[1:])
    risk_penalty = sum(RISK_WEIGHT * risk_grid[p.y][p.x] for p in path[1:])
    return RouteMetrics(
        path=list(path), steps=max(0, len(path) - 1), terrain_cost=terrain_cost,
        risk_penalty=risk_penalty, total_cost=terrain_cost + risk_penalty,
        estimated_water=max(0, len(path) - 1), event_exposure=event_exposure(path, events),
    )


@router.post("/plan", response_model=RoutePlanResponse)
def plan_route(request: RoutePlanRequest) -> RoutePlanResponse:
    """Plan toward an actual generated spice field without changing state."""
    state = engine.state()
    world = state.world
    if request.spice_field_index < 0 or request.spice_field_index >= len(world.spice_fields):
        raise HTTPException(
            status_code=422,
            detail=(
                f"spice_field_index must be between 0 and "
                f"{len(world.spice_fields) - 1} for this world"
            ),
        )

    destination = world.spice_fields[request.spice_field_index]
    risk_grid = predict_risk_grid(world.seed, world.width, world.height)
    result = find_route(
        world=world,
        start=Point(x=state.harvester.x, y=state.harvester.y),
        destination=destination,
        risk_grid=risk_grid,
        available_water=state.harvester.water,
    )
    return RoutePlanResponse(
        status=result.status,
        world_seed=world.seed,
        simulation_tick=state.tick,
        start=Point(x=state.harvester.x, y=state.harvester.y),
        destination=destination,
        path=list(result.path),
        steps=result.steps,
        terrain_cost=result.terrain_cost,
        risk_penalty=result.risk_penalty,
        total_cost=result.total_cost,
        estimated_water=result.estimated_water,
        available_water=result.available_water,
        minimum_required_water=result.minimum_required_water,
        path_risk=[
            RouteRiskPoint(x=point.x, y=point.y, probability=point.probability)
            for point in result.path_risk
        ],
    )


@router.post("/reroute", response_model=RerouteResponse)
def reroute(request: RerouteRequest) -> RerouteResponse:
    """Replan around active simulated event locations without changing state."""
    state, snapshot = engine.planning_snapshot()
    world = state.world
    if request.world_seed != world.seed or request.simulation_tick != state.tick:
        raise HTTPException(status_code=409, detail={"reason": "stale_simulation_snapshot"})
    if request.start != Point(x=state.harvester.x, y=state.harvester.y) or request.available_water != state.harvester.water:
        raise HTTPException(status_code=409, detail={"reason": "stale_harvester_state"})
    if request.spice_field_index < 0 or request.spice_field_index >= len(world.spice_fields):
        raise HTTPException(status_code=422, detail={"reason": "invalid_destination"})

    destination = world.spice_fields[request.spice_field_index]
    if request.destination != destination:
        raise HTTPException(status_code=409, detail={"reason": "stale_destination"})
    risk_grid = predict_risk_grid(world.seed, world.width, world.height)
    current_route = find_route(
        world, request.start, destination, risk_grid, state.harvester.water,
    )
    if current_route.status in {"insufficient_water", "unreachable"}:
        outcome = current_route.status
        reason = (
            "insufficient_water_for_any_route"
            if outcome == "insufficient_water"
            else "destination_unreachable"
        )
        return RerouteResponse(
            outcome=outcome,
            reason=reason,
            world_seed=world.seed,
            simulation_tick=state.tick,
            start=request.start,
            destination=destination,
            available_water=state.harvester.water,
            triggering_event_ids=[],
            original_route=RouteMetrics(
                path=[], steps=0, terrain_cost=0, risk_penalty=0,
                total_cost=0, estimated_water=0, event_exposure=0,
            ),
            revised_route=None,
        )

    path = request.original_path
    if path[0] != request.start or path[-1] != destination:
        raise HTTPException(status_code=422, detail={"reason": "invalid_original_route"})
    for point in path:
        if point.x >= world.width or point.y >= world.height or world.terrain[point.y][point.x] == "rock":
            raise HTTPException(status_code=422, detail={"reason": "invalid_original_route"})
    if any(abs(a.x - b.x) + abs(a.y - b.y) != 1 for a, b in zip(path, path[1:])):
        raise HTTPException(status_code=422, detail={"reason": "invalid_original_route"})
    if len(path) - 1 > state.harvester.water:
        raise HTTPException(status_code=422, detail={"reason": "invalid_original_route"})

    active_events = snapshot.active_events
    original = _metrics(world, path, risk_grid, active_events)
    common = dict(
        world_seed=world.seed, simulation_tick=state.tick, start=request.start,
        destination=destination, available_water=state.harvester.water,
        triggering_event_ids=[event.id for event in active_events
                              if event_exposure(path, [event]) > 0],
        original_route=original,
    )
    if original.event_exposure == 0:
        return RerouteResponse(
            outcome="no_relevant_event", reason="no_active_event_within_relevance_radius",
            revised_route=None, **common,
        )

    safer = find_safer_route(world, request.start, destination, risk_grid,
                             state.harvester.water, active_events, original.event_exposure)
    if safer is not None:
        revised = _metrics(world, list(safer.path), risk_grid, active_events)
        return RerouteResponse(
            outcome="rerouted", reason="safer_event_exposure_route_found",
            revised_route=revised, **common,
        )

    # Distinguish a water-blocked safer route from a true absence of one.
    unrestricted_safer = find_safer_route(
        world, request.start, destination, risk_grid, world.width * world.height,
        active_events, original.event_exposure,
    )
    if unrestricted_safer is not None:
        return RerouteResponse(
            outcome="insufficient_water", reason="insufficient_water_for_any_route",
            revised_route=None, **common,
        )
    return RerouteResponse(
        outcome="no_safer_route", reason="no_feasible_route_with_lower_event_exposure",
        revised_route=None, **common,
    )
