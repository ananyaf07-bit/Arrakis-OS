"""Read-only route planning endpoint for the current simulation snapshot."""

from fastapi import APIRouter, HTTPException

from app.risk_prediction import predict_risk_grid
from app.routing.astar import find_route
from app.routing.models import RoutePlanRequest, RoutePlanResponse, RouteRiskPoint
from app.simulation.engine import engine
from app.simulation.models import Point

router = APIRouter(prefix="/api/routes", tags=["routing"])


@router.post("/plan", response_model=RoutePlanResponse)
def plan_route(request: RoutePlanRequest) -> RoutePlanResponse:
    """Plan toward an actual generated spice field without changing state."""
    state = engine.state()
    world = state.world
    if request.spice_field_index >= len(world.spice_fields):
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
