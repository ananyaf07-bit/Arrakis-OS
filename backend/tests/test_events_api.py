import unittest
from unittest.mock import patch

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api.events import router as events_router
from app.api.risk import router as risk_router
from app.api.simulation import router as simulation_router
from app.events.service import ThreatEventService
from app.main import app as application
from app.simulation.engine import SimulationEngine


def simulated_high_risk_grid(_seed, _width, _height):
    return tuple(tuple(0.8 for _ in range(40)) for _ in range(40))


class EventsApiTests(unittest.TestCase):
    def setUp(self):
        event_service = ThreatEventService(simulated_high_risk_grid, generation_chance=1.0)
        self.engine = SimulationEngine(event_service=event_service)
        simulation_engine_patch = patch("app.api.simulation.engine", self.engine)
        events_engine_patch = patch("app.api.events.engine", self.engine)
        simulation_engine_patch.start()
        events_engine_patch.start()
        self.addCleanup(simulation_engine_patch.stop)
        self.addCleanup(events_engine_patch.stop)

        isolated_app = FastAPI()
        isolated_app.include_router(simulation_router)
        isolated_app.include_router(events_router)
        self.client = TestClient(isolated_app)

    def test_empty_response_shape_and_synthetic_labels(self):
        response = self.client.get("/api/events")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {
                "current_tick": 0,
                "world_seed": 42,
                "data_source": "synthetic_simulation",
                "active_events": [],
                "historical_events": [],
            },
        )

    def test_active_event_appears_after_tick_with_all_event_fields(self):
        self.client.post("/api/simulation/tick")
        payload = self.client.get("/api/events").json()
        self.assertEqual(payload["current_tick"], 1)
        self.assertEqual(payload["world_seed"], 42)
        self.assertEqual(payload["data_source"], "synthetic_simulation")
        self.assertEqual(len(payload["active_events"]), 1)
        event = payload["active_events"][0]
        self.assertEqual(
            set(event),
            {
                "id", "world_seed", "x", "y", "detected_tick", "risk_probability",
                "intensity", "severity", "status", "resolved_tick", "data_source",
            },
        )
        self.assertEqual(event["world_seed"], 42)
        self.assertEqual(event["status"], "active")
        self.assertIsNone(event["resolved_tick"])
        self.assertEqual(event["data_source"], "synthetic_simulation")
        self.assertTrue(0.0 <= event["risk_probability"] <= 1.0)
        self.assertTrue(0.0 <= event["intensity"] <= 1.0)
        self.assertIn(event["severity"], {"low", "moderate", "high", "critical"})

    def test_expired_events_are_returned_as_history(self):
        for _ in range(5):
            self.client.post("/api/simulation/tick")
        payload = self.client.get("/api/events").json()
        self.assertEqual(payload["current_tick"], 5)
        self.assertEqual(len(payload["historical_events"]), 1)
        event = payload["historical_events"][0]
        self.assertEqual(event["status"], "resolved")
        self.assertEqual(event["resolved_tick"], 5)

    def test_repeated_get_is_read_only_and_does_not_advance_tick(self):
        self.client.post("/api/simulation/tick")
        before = self.client.get("/api/events").json()
        repeated = self.client.get("/api/events").json()
        after = self.client.get("/api/simulation/state").json()
        self.assertEqual(repeated, before)
        self.assertEqual(after["tick"], 1)
        self.assertEqual(self.engine.event_snapshot().current_tick, 1)

    def test_existing_world_risk_and_simulation_endpoints_remain_available(self):
        client = TestClient(application)
        self.assertEqual(client.get("/api/world").status_code, 200)
        self.assertEqual(client.get("/api/risk", params={"seed": 42}).status_code, 200)
        self.assertEqual(client.get("/api/simulation/state").status_code, 200)
        self.assertEqual(client.get("/api/events").status_code, 200)


if __name__ == "__main__":
    unittest.main()
