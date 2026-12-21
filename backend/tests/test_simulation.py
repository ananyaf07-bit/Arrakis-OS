import unittest
from fastapi.testclient import TestClient

from app.main import app
from app.simulation.engine import SimulationEngine
from app.simulation.models import Harvester


class SimulationEngineTests(unittest.TestCase):
    def test_reset_is_deterministic_and_harvester_is_traversable(self):
        engine = SimulationEngine()
        initial = engine.state()
        repeated = engine.reset()
        self.assertEqual(initial.model_dump(), repeated.model_dump())
        h = repeated.harvester
        self.assertNotEqual(repeated.world.terrain[h.y][h.x], "rock")

    def test_tick_and_status_operations(self):
        engine = SimulationEngine()
        self.assertEqual(engine.tick().tick, 1)
        self.assertEqual(engine.tick().tick, 2)
        self.assertEqual(engine.start().status, "running")
        self.assertEqual(engine.pause().status, "paused")
        reset = engine.reset()
        self.assertEqual((reset.tick, reset.status), (0, "paused"))

    def test_invalid_harvester_position_rejected(self):
        engine = SimulationEngine()
        with self.assertRaises(ValueError):
            Harvester.model_validate_for_world({"x": engine.state().world.width, "y": 0, "water": 10, "max_water": 10}, engine.state().world)


class SimulationApiTests(unittest.TestCase):
    def test_day_one_and_simulation_endpoints(self):
        client = TestClient(app)
        self.assertEqual(client.get("/api/health").status_code, 200)
        self.assertEqual(client.get("/api/world").status_code, 200)
        state = client.get("/api/simulation/state").json()
        self.assertEqual(state["tick"], 0)
        tick = client.post("/api/simulation/tick").json()
        self.assertEqual(tick["tick"], state["tick"] + 1)
        self.assertEqual(client.post("/api/simulation/start").json()["status"], "running")
        self.assertEqual(client.post("/api/simulation/pause").json()["status"], "paused")
        reset = client.post("/api/simulation/reset").json()
        self.assertEqual((reset["tick"], reset["status"]), (0, "paused"))
        h = reset["harvester"]
        self.assertNotEqual(reset["world"]["terrain"][h["y"]][h["x"]], "rock")


if __name__ == "__main__":
    unittest.main()
