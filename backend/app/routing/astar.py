"""Deterministic risk-aware A* routing over an existing desert world."""
from __future__ import annotations

import heapq
import math
from collections import deque
from dataclasses import dataclass
from itertools import count
from typing import Literal

from app.risk_prediction import RiskGrid
from app.simulation.models import Point, WorldModel
from app.events.models import ThreatEvent

RISK_WEIGHT = 2.0
TERRAIN_COSTS = {"sand": 1.0, "dune": 2.0}
# Stable tie order: north, west, east, south.
NEIGHBORS = ((0, -1), (-1, 0), (1, 0), (0, 1))
EVENT_RELEVANCE_RADIUS = 2


@dataclass(frozen=True)
class PathRisk:
    """Synthetic risk probability at one coordinate in the selected path."""

    x: int
    y: int
    probability: float


@dataclass(frozen=True)
class RouteResult:
    """Path and cost breakdown, or a reason no feasible route was found."""

    status: Literal["success", "insufficient_water", "unreachable"]
    path: tuple[Point, ...]
    steps: int
    terrain_cost: float
    risk_penalty: float
    total_cost: float
    estimated_water: int
    available_water: int
    minimum_required_water: int | None
    path_risk: tuple[PathRisk, ...]


@dataclass(frozen=True)
class _SearchResult:
    path: tuple[tuple[int, int], ...]
    terrain_cost: float
    risk_penalty: float


def find_route(
    world: WorldModel,
    start: Point,
    destination: Point,
    risk_grid: RiskGrid,
    available_water: int,
) -> RouteResult:
    """Find the lowest weighted-cost four-way route within the water budget.

    Entering a sand or dune cell costs its fixed terrain cost plus 2.0 times
    that cell's synthetic risk probability. Each movement step uses one water
    unit. Water stations are ordinary traversable cells; no refilling occurs.
    """
    if available_water < 0:
        raise ValueError("available_water cannot be negative")
    _validate_coordinates(world, start, "start")
    _validate_coordinates(world, destination, "destination")
    _validate_risk_grid(world, risk_grid)

    start_cell = (start.x, start.y)
    destination_cell = (destination.x, destination.y)
    if start_cell == destination_cell:
        return _result("success", (start_cell,), 0.0, 0.0, risk_grid, available_water)

    feasible = _astar(world, start_cell, destination_cell, risk_grid, available_water)
    if feasible is not None:
        return _result("success", feasible.path, feasible.terrain_cost, feasible.risk_penalty, risk_grid, available_water)

    unrestricted = _astar(world, start_cell, destination_cell, risk_grid, None)
    if unrestricted is None:
        return RouteResult("unreachable", (), 0, 0.0, 0.0, 0.0, 0, available_water, None, ())
    # Report the minimum number of moves required by any traversable route,
    # which can differ from the step count of the lowest-cost route.
    minimum_steps = _minimum_steps(world, start_cell, destination_cell)
    return RouteResult("insufficient_water", (), 0, 0.0, 0.0, 0.0, 0, available_water, minimum_steps, ())


def event_exposure(path: tuple[Point, ...] | list[Point], events: tuple[ThreatEvent, ...] | list[ThreatEvent]) -> int:
    """Count event/path-cell pairs within the inclusive 2-cell Euclidean radius.

    This is a geometric count derived only from active event locations. It is
    not an ML probability and does not use event severity or intensity.
    """
    radius_squared = EVENT_RELEVANCE_RADIUS ** 2
    return sum(
        1
        for event in events
        for point in path
        if (point.x - event.x) ** 2 + (point.y - event.y) ** 2 <= radius_squared
    )


def find_safer_route(
    world: WorldModel,
    start: Point,
    destination: Point,
    risk_grid: RiskGrid,
    available_water: int,
    events: tuple[ThreatEvent, ...] | list[ThreatEvent],
    original_exposure: int,
) -> RouteResult | None:
    """Find minimum existing-cost route with strictly lower event exposure.

    `None` means no water-feasible route has exposure below the supplied
    baseline. Ordinary `find_route` is unchanged.
    """
    if available_water < 0:
        raise ValueError("available_water cannot be negative")
    _validate_coordinates(world, start, "start")
    _validate_coordinates(world, destination, "destination")
    _validate_risk_grid(world, risk_grid)
    exposure_grid = tuple(
        tuple(sum((x - event.x) ** 2 + (y - event.y) ** 2 <= EVENT_RELEVANCE_RADIUS ** 2 for event in events)
              for x in range(world.width))
        for y in range(world.height)
    )
    search = _astar(world, (start.x, start.y), (destination.x, destination.y), risk_grid,
                    available_water, exposure_grid, max(0, original_exposure - 1))
    if search is None:
        return None
    return _result("success", search.path, search.terrain_cost, search.risk_penalty, risk_grid, available_water)


def _validate_coordinates(world: WorldModel, point: Point, name: str) -> None:
    if point.x >= world.width or point.y >= world.height:
        raise ValueError(f"{name} coordinate is outside the world")
    if world.terrain[point.y][point.x] == "rock":
        raise ValueError(f"{name} coordinate is impassable rock")


def _validate_risk_grid(world: WorldModel, risk_grid: RiskGrid) -> None:
    if len(risk_grid) != world.height or any(len(row) != world.width for row in risk_grid):
        raise ValueError("risk grid dimensions must match the world")
    if any(not math.isfinite(value) or not 0.0 <= value <= 1.0 for row in risk_grid for value in row):
        raise ValueError("risk probabilities must be finite values between 0 and 1")


def _heuristic(cell: tuple[int, int], goal: tuple[int, int]) -> float:
    return abs(cell[0] - goal[0]) + abs(cell[1] - goal[1])


def _minimum_steps(world: WorldModel, start: tuple[int, int], goal: tuple[int, int]) -> int:
    """Return the shortest traversable step count, ignoring terrain and risk cost."""
    queue = deque([(start[0], start[1], 0)])
    visited = {start}
    while queue:
        x, y, steps = queue.popleft()
        if (x, y) == goal:
            return steps
        for dx, dy in NEIGHBORS:
            cell = (x + dx, y + dy)
            nx, ny = cell
            if (nx < 0 or ny < 0 or nx >= world.width or ny >= world.height
                    or cell in visited or world.terrain[ny][nx] == "rock"):
                continue
            visited.add(cell)
            queue.append((nx, ny, steps + 1))
    raise RuntimeError("reachable route was found but no traversable path exists")


def _astar(
    world: WorldModel,
    start: tuple[int, int],
    goal: tuple[int, int],
    risk_grid: RiskGrid,
    max_steps: int | None,
    exposure_grid: tuple[tuple[int, ...], ...] | None = None,
    max_exposure: int | None = None,
) -> _SearchResult | None:
    """Search position/step states so the water limit cannot hide alternatives."""
    sequence = count()
    start_exposure = exposure_grid[start[1]][start[0]] if exposure_grid is not None else 0
    if max_exposure is not None and start_exposure > max_exposure:
        return None
    start_state = (start[0], start[1], 0, start_exposure)
    frontier: list[tuple[float, float, int, int, tuple[int, int, int, int]]] = []
    heapq.heappush(frontier, (_heuristic(start, goal), 0.0, 0, next(sequence), start_state))

    constrained = max_steps is not None or max_exposure is not None
    def state_key(state: tuple[int, int, int, int]) -> tuple[int, int] | tuple[int, int, int, int]:
        return state if constrained else state[:2]

    best_cost = {state_key(start_state): 0.0}
    previous: dict[tuple[int, int, int, int], tuple[int, int, int, int]] = {}

    while frontier:
        _, cost_so_far, _, _, state = heapq.heappop(frontier)
        x, y, steps, exposure = state
        if cost_so_far != best_cost.get(state_key(state)):
            continue
        if (x, y) == goal:
            states = [state]
            while states[-1] != start_state:
                states.append(previous[states[-1]])
            cells = tuple((cell_x, cell_y) for cell_x, cell_y, _, _ in reversed(states))
            terrain_total = 0.0
            risk_total = 0.0
            for cell_x, cell_y in cells[1:]:
                terrain_total += TERRAIN_COSTS[world.terrain[cell_y][cell_x]]
                risk_total += RISK_WEIGHT * risk_grid[cell_y][cell_x]
            return _SearchResult(cells, terrain_total, risk_total)

        if max_steps is not None and steps >= max_steps:
            continue
        for dx, dy in NEIGHBORS:
            nx, ny = x + dx, y + dy
            if nx < 0 or ny < 0 or nx >= world.width or ny >= world.height:
                continue
            terrain = world.terrain[ny][nx]
            if terrain == "rock":
                continue
            next_steps = steps + 1
            next_exposure = exposure + (exposure_grid[ny][nx] if exposure_grid is not None else 0)
            if max_exposure is not None and next_exposure > max_exposure:
                continue
            next_state = (nx, ny, next_steps, next_exposure)
            step_cost = TERRAIN_COSTS[terrain] + RISK_WEIGHT * risk_grid[ny][nx]
            next_cost = cost_so_far + step_cost
            next_key = state_key(next_state)
            if next_cost >= best_cost.get(next_key, math.inf):
                continue
            best_cost[next_key] = next_cost
            previous[next_state] = state
            estimate = next_cost + _heuristic((nx, ny), goal)
            heapq.heappush(frontier, (estimate, next_cost, next_steps, next(sequence), next_state))
    return None


def _result(
    status: Literal["success", "insufficient_water", "unreachable"],
    cells: tuple[tuple[int, int], ...],
    terrain_cost: float,
    risk_penalty: float,
    risk_grid: RiskGrid,
    available_water: int,
) -> RouteResult:
    path = tuple(Point(x=x, y=y) for x, y in cells)
    steps = max(0, len(path) - 1)
    return RouteResult(
        status=status,
        path=path,
        steps=steps,
        terrain_cost=terrain_cost,
        risk_penalty=risk_penalty,
        total_cost=terrain_cost + risk_penalty,
        estimated_water=steps,
        available_water=available_water,
        minimum_required_water=steps,
        path_risk=tuple(PathRisk(x=point.x, y=point.y, probability=risk_grid[point.y][point.x]) for point in path),
    )
