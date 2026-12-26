import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.routes import router
from app.events.models import ThreatEvent, ThreatEventSnapshot
from app.risk_prediction import RiskGrid
from app.routing.astar import event_exposure, find_route, find_safer_route
from app.simulation.models import Harvester, Point, SimulationState, WorldModel


def world(rows: int = 9, cols: int = 9, terrain: list[list[str]] | None = None) -> WorldModel:
    cells = terrain or [["sand"] * cols for _ in range(rows)]
    return WorldModel(
        width=cols, height=rows, terrain=cells,
        terrain_movement_costs={"sand": 1, "dune": 2, "rock": 3},
        spice_fields=[Point(x=cols - 1, y=rows // 2)], settlements=[], water_stations=[], seed=42,
    )


def grid(w: WorldModel, value: float = 0.0) -> RiskGrid:
    return tuple(tuple(value for _ in range(w.width)) for _ in range(w.height))


def event(x: int, y: int, id: str = "event") -> ThreatEvent:
    return ThreatEvent(id=id, world_seed=42, x=x, y=y, detected_tick=1,
                       risk_probability=0.99, intensity=1.0, severity="critical", status="active")


def straight_path(w: WorldModel) -> list[Point]:
    return [Point(x=x, y=w.height // 2) for x in range(w.width)]


class ReroutingSearchTests(unittest.TestCase):
    def test_event_intersecting_original_route_has_positive_exposure_and_safer_route(self):
        w = world()
        path, events = straight_path(w), [event(4, 4)]
        exposure = event_exposure(path, events)
        result = find_safer_route(w, path[0], path[-1], grid(w), 30, events, exposure)
        self.assertGreater(exposure, 0)
        self.assertIsNotNone(result)
        self.assertLess(event_exposure(result.path, events), exposure)

    def test_inclusive_two_cell_radius_and_outside_radius(self):
        path = [Point(x=4, y=4)]
        self.assertEqual(event_exposure(path, [event(4, 6)]), 1)
        self.assertEqual(event_exposure(path, [event(4, 7)]), 0)

    def test_multiple_active_events_are_counted_independently(self):
        path = straight_path(world())
        events = [event(3, 4, "one"), event(5, 4, "two")]
        self.assertEqual(event_exposure(path, events), 10)
        result = find_safer_route(world(), path[0], path[-1], grid(world()), 30, events,
                                  event_exposure(path, events))
        self.assertIsNotNone(result)
        self.assertLess(event_exposure(result.path, events), 10)

    def test_lower_exposure_wins_even_when_existing_cost_is_higher(self):
        terrain = [["sand"] * 9 for _ in range(9)]
        terrain[0] = ["dune"] * 9
        terrain[8] = ["dune"] * 9
        w = world(terrain=terrain)
        original = straight_path(w)
        events = [event(4, 4)]
        baseline = find_route(w, original[0], original[-1], grid(w), 30)
        safer = find_safer_route(w, original[0], original[-1], grid(w), 30, events,
                                 event_exposure(original, events))
        self.assertIsNotNone(safer)
        self.assertLess(event_exposure(safer.path, events), event_exposure(original, events))
        self.assertGreater(safer.total_cost, baseline.total_cost)

    def test_water_constrained_safer_alternative_is_not_returned(self):
        w = world()
        path, events = straight_path(w), [event(4, 4)]
        result = find_safer_route(w, path[0], path[-1], grid(w), 8, events,
                                  event_exposure(path, events))
        unrestricted = find_safer_route(w, path[0], path[-1], grid(w), 81, events,
                                        event_exposure(path, events))
        self.assertIsNone(result)
        self.assertIsNotNone(unrestricted)
        self.assertGreater(unrestricted.steps, 8)

    def test_no_safer_route_in_single_corridor(self):
        w = world(rows=1, cols=5)
        path = [Point(x=x, y=0) for x in range(5)]
        events = [event(x, 0, f"e{x}") for x in range(5)]
        self.assertIsNone(find_safer_route(w, path[0], path[-1], grid(w), 10, events,
                                           event_exposure(path, events)))

    def test_repeated_search_is_deterministic(self):
        w, events = world(), [event(4, 4)]
        path = straight_path(w)
        first = find_safer_route(w, path[0], path[-1], grid(w), 30, events,
                                 event_exposure(path, events))
        second = find_safer_route(w, path[0], path[-1], grid(w), 30, events,
                                  event_exposure(path, events))
        self.assertEqual(first, second)


class RerouteApiTests(unittest.TestCase):
    def setUp(self):
        self.world = world()
        self.state = SimulationState(
            world=self.world, tick=1, status="paused",
            harvester=Harvester(x=0, y=4, water=30, max_water=30),
        )
        self.events = [event(4, 4, "trigger")]
        self.snapshot = ThreatEventSnapshot(current_tick=1, world_seed=42,
                                            active_events=self.events, historical_events=[])

        class FakeEngine:
            def planning_snapshot(inner):
                return self.state.model_copy(deep=True), self.snapshot.model_copy(deep=True)

        self.engine = FakeEngine()
        self.app = FastAPI()
        self.app.include_router(router)
        self.client = TestClient(self.app)
        self.patch_engine = patch("app.api.routes.engine", self.engine)
        self.patch_risk = patch("app.api.routes.predict_risk_grid", side_effect=lambda *_args: grid(self.world))
        self.patch_engine.start()
        self.patch_risk.start()
        self.addCleanup(self.patch_engine.stop)
        self.addCleanup(self.patch_risk.stop)

    def payload(self):
        return {"spice_field_index": 0, "world_seed": 42, "simulation_tick": 1,
                "destination": self.world.spice_fields[0].model_dump(),
                "start": {"x": 0, "y": 4}, "available_water": 30,
                "original_path": [point.model_dump() for point in straight_path(self.world)]}

    def test_event_on_route_reroutes_and_returns_comparable_metrics_and_trigger(self):
        response = self.client.post("/api/routes/reroute", json=self.payload())
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["outcome"], "rerouted")
        self.assertEqual(body["reason"], "safer_event_exposure_route_found")
        self.assertEqual(body["triggering_event_ids"], ["trigger"])
        self.assertLess(body["revised_route"]["event_exposure"], body["original_route"]["event_exposure"])
        for key in ("steps", "terrain_cost", "risk_penalty", "total_cost", "estimated_water", "event_exposure"):
            self.assertIn(key, body["original_route"])
            self.assertIn(key, body["revised_route"])

    def test_event_outside_radius_returns_no_relevant_event(self):
        self.snapshot.active_events = [event(4, 7, "far")]
        body = self.client.post("/api/routes/reroute", json=self.payload()).json()
        self.assertEqual(body["outcome"], "no_relevant_event")
        self.assertEqual(body["triggering_event_ids"], [])

    def test_water_constraint_and_no_safer_route_are_distinct(self):
        payload = self.payload()
        payload["available_water"] = 8
        self.state.harvester.water = 8
        body = self.client.post("/api/routes/reroute", json=payload).json()
        self.assertEqual(body["outcome"], "insufficient_water")

        corridor = world(rows=1, cols=5)
        self.world = corridor
        self.state.world = corridor
        self.state.harvester = Harvester(x=0, y=0, water=10, max_water=10)
        self.snapshot.active_events = [event(x, 0, f"e{x}") for x in range(5)]
        payload = {"spice_field_index": 0, "world_seed": 42, "simulation_tick": 1,
                   "destination": self.world.spice_fields[0].model_dump(),
                   "start": {"x": 0, "y": 0}, "available_water": 10,
                   "original_path": [{"x": x, "y": 0} for x in range(5)]}
        body = self.client.post("/api/routes/reroute", json=payload).json()
        self.assertEqual(body["outcome"], "no_safer_route")

    def test_no_mutation_and_repeated_request_is_deterministic(self):
        before_state = self.state.model_dump()
        before_events = self.snapshot.model_dump()
        first = self.client.post("/api/routes/reroute", json=self.payload())
        second = self.client.post("/api/routes/reroute", json=self.payload())
        self.assertEqual(first.json(), second.json())
        self.assertEqual(self.state.model_dump(), before_state)
        self.assertEqual(self.snapshot.model_dump(), before_events)

    def test_stale_tick_and_invalid_destination_are_rejected_distinctly(self):
        payload = self.payload()
        payload["simulation_tick"] = 0
        stale = self.client.post("/api/routes/reroute", json=payload)
        self.assertEqual(stale.status_code, 409)
        self.assertEqual(stale.json()["detail"]["reason"], "stale_simulation_snapshot")
        payload = self.payload()
        payload["spice_field_index"] = 9
        invalid = self.client.post("/api/routes/reroute", json=payload)
        self.assertEqual(invalid.status_code, 422)
        self.assertEqual(invalid.json()["detail"]["reason"], "invalid_destination")
        payload = self.payload()
        payload["destination"] = {"x": 0, "y": 0}
        stale_destination = self.client.post("/api/routes/reroute", json=payload)
        self.assertEqual(stale_destination.status_code, 409)
        self.assertEqual(stale_destination.json()["detail"]["reason"], "stale_destination")

    def test_initial_unreachable_and_insufficient_water_have_distinct_outcomes(self):
        self.world = world(rows=1, cols=3, terrain=[["sand", "rock", "sand"]])
        self.state.world = self.world
        self.state.harvester = Harvester(x=0, y=0, water=10, max_water=10)
        payload = {"spice_field_index": 0, "world_seed": 42, "simulation_tick": 1,
                   "destination": self.world.spice_fields[0].model_dump(),
                   "start": {"x": 0, "y": 0}, "available_water": 10,
                   "original_path": [{"x": 0, "y": 0}, {"x": 1, "y": 0}, {"x": 2, "y": 0}]}
        self.assertEqual(self.client.post("/api/routes/reroute", json=payload).json()["outcome"], "unreachable")

        self.world = world(rows=1, cols=3)
        self.state.world = self.world
        self.state.harvester = Harvester(x=0, y=0, water=1, max_water=10)
        payload.update({"destination": self.world.spice_fields[0].model_dump(), "available_water": 1,
                        "original_path": [{"x": 0, "y": 0}, {"x": 1, "y": 0}, {"x": 2, "y": 0}]})
        self.assertEqual(self.client.post("/api/routes/reroute", json=payload).json()["outcome"], "insufficient_water")


if __name__ == "__main__":
    unittest.main()
