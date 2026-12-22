import unittest
from types import SimpleNamespace
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.main import app
from app.routing.astar import RouteResult
from app.simulation.engine import SimulationEngine


class RoutingApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = SimulationEngine()
        self.engine_patch = patch("app.api.routes.engine", self.engine)
        self.engine_patch.start()
        self.addCleanup(self.engine_patch.stop)
        self.client = TestClient(app)

    def test_valid_spice_field_returns_schema_and_deterministic_route(self):
        before = self.engine.state()
        payload = {"spice_field_index": 0}
        response = self.client.post("/api/routes/plan", json=payload)
        repeated = self.client.post("/api/routes/plan", json=payload)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), repeated.json())
        result = response.json()
        self.assertEqual(
            set(result),
            {
                "status", "world_seed", "simulation_tick", "start", "destination",
                "path", "steps", "terrain_cost", "risk_penalty", "total_cost",
                "estimated_water", "available_water", "minimum_required_water",
                "path_risk", "data_source",
            },
        )
        self.assertEqual(result["status"], "success")
        self.assertEqual(result["world_seed"], before.world.seed)
        self.assertEqual(result["simulation_tick"], before.tick)
        self.assertEqual(result["destination"], before.world.spice_fields[0].model_dump())
        self.assertEqual(result["path"][0], result["start"])
        self.assertEqual(result["path"][-1], result["destination"])
        self.assertEqual(result["data_source"], "synthetic_simulation")
        self.assertEqual(len(result["path_risk"]), len(result["path"]))

        after = self.engine.state()
        self.assertEqual(after.model_dump(), before.model_dump())

    def test_invalid_and_out_of_range_spice_field_indices_are_rejected(self):
        self.assertEqual(self.client.post("/api/routes/plan", json={"spice_field_index": -1}).status_code, 422)
        self.assertEqual(self.client.post("/api/routes/plan", json={"spice_field_index": "invalid"}).status_code, 422)
        index_after_last = len(self.engine.state().world.spice_fields)
        response = self.client.post("/api/routes/plan", json={"spice_field_index": index_after_last})
        self.assertEqual(response.status_code, 422)
        self.assertIn("spice_field_index", response.json()["detail"])

    def test_insufficient_water_has_no_invalid_path(self):
        state = self.engine.state()
        destination = state.world.spice_fields[0]
        start = next(
            (x, y)
            for y, row in enumerate(state.world.terrain)
            for x, terrain in enumerate(row)
            if terrain != "rock" and (x, y) != (destination.x, destination.y)
        )
        state.harvester.x, state.harvester.y = start
        state.harvester.water = 0
        fake_engine = SimpleNamespace(state=lambda: state.model_copy(deep=True))
        with patch("app.api.routes.engine", fake_engine), patch(
            "app.api.routes.predict_risk_grid",
            return_value=tuple(tuple(0.0 for _ in range(state.world.width)) for _ in range(state.world.height)),
        ):
            response = self.client.post("/api/routes/plan", json={"spice_field_index": 0})

        self.assertEqual(response.status_code, 200)
        result = response.json()
        self.assertEqual(result["status"], "insufficient_water")
        self.assertEqual(result["path"], [])
        self.assertEqual(result["estimated_water"], 0)
        self.assertEqual(result["available_water"], 0)
        self.assertGreater(result["minimum_required_water"], 0)

    def test_unreachable_result_is_returned_without_a_path(self):
        state = self.engine.state()
        unreachable = RouteResult(
            status="unreachable",
            path=(),
            steps=0,
            terrain_cost=0.0,
            risk_penalty=0.0,
            total_cost=0.0,
            estimated_water=0,
            available_water=state.harvester.water,
            minimum_required_water=None,
            path_risk=(),
        )
        with patch("app.api.routes.find_route", return_value=unreachable):
            response = self.client.post("/api/routes/plan", json={"spice_field_index": 0})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["status"], "unreachable")
        self.assertEqual(response.json()["path"], [])

    def test_existing_world_simulation_risk_and_events_endpoints_remain_available(self):
        self.assertEqual(self.client.get("/api/world").status_code, 200)
        self.assertEqual(self.client.get("/api/simulation/state").status_code, 200)
        self.assertEqual(self.client.get("/api/risk", params={"seed": 42}).status_code, 200)
        self.assertEqual(self.client.get("/api/events").status_code, 200)


if __name__ == "__main__":
    unittest.main()
