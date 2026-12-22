import unittest

from app.events.models import ThreatEvent
from app.events.service import (
    EVENT_GENERATION_CHANCE,
    EVENT_LIFETIME_TICKS,
    RISK_THRESHOLD,
    SPATIAL_EXCLUSION_RADIUS,
    ThreatEventService,
    classify_severity,
)
from app.simulation.engine import SimulationEngine


def risk_grid(default: float = 0.0, spots: dict[tuple[int, int], float] | None = None):
    grid = [[default for _ in range(40)] for _ in range(40)]
    for (x, y), probability in (spots or {}).items():
        grid[y][x] = probability
    return tuple(tuple(row) for row in grid)


class ThreatEventServiceTests(unittest.TestCase):
    def make_service(self, grid=None, **kwargs):
        values = grid if grid is not None else risk_grid(default=0.8)
        kwargs.setdefault("generation_chance", 1.0)
        return ThreatEventService(lambda _seed, _width, _height: values, **kwargs)

    def test_generation_is_deterministic_for_same_seed_and_tick(self):
        first, repeated = self.make_service(), self.make_service()
        first.reset(42)
        repeated.reset(42)
        first.advance(42, 1)
        repeated.advance(42, 1)
        self.assertEqual(first.snapshot(1), repeated.snapshot(1))
        event = first.snapshot(1).active_events[0]
        self.assertEqual(event.id, f"sim-42-1-{event.x}-{event.y}")

    def test_distinct_ticks_progress_and_create_at_most_one_event_each(self):
        service = self.make_service()
        service.reset(42)
        service.advance(42, 1)
        first = service.snapshot(1).active_events
        service.advance(42, 2)
        second = service.snapshot(2).active_events
        self.assertEqual(len(first), 1)
        self.assertEqual(len(second), 2)
        self.assertEqual([event.detected_tick for event in second], [1, 2])
        self.assertNotEqual(second[0].id, second[1].id)

    def test_candidates_below_risk_threshold_do_not_generate_events(self):
        values = risk_grid(spots={(20, 20): RISK_THRESHOLD - 0.001})
        service = self.make_service(values, generation_chance=1.0)
        service.reset(42)
        service.advance(42, 1)
        self.assertEqual(service.snapshot(1).active_events, [])

    def test_spatial_exclusion_prevents_nearby_active_duplicates(self):
        spots = {
            (20 + dx, 20 + dy): 0.9
            for dx in range(-1, 2)
            for dy in range(-1, 2)
        }
        service = self.make_service(
            risk_grid(spots=spots), generation_chance=1.0, exclusion_radius=SPATIAL_EXCLUSION_RADIUS
        )
        service.reset(42)
        service.advance(42, 1)
        first = service.snapshot(1).active_events[0]
        service.advance(42, 2)
        active = service.snapshot(2).active_events
        self.assertEqual(len(active), 1)
        self.assertEqual(active[0].id, first.id)

    def test_event_is_idempotent_when_same_tick_is_processed_twice(self):
        calls = []

        def provider(seed, width, height):
            calls.append((seed, width, height))
            return risk_grid(default=0.8)

        service = ThreatEventService(provider, generation_chance=1.0)
        service.reset(42)
        service.advance(42, 1)
        first = service.snapshot(1)
        service.advance(42, 1)
        self.assertEqual(service.snapshot(1), first)
        self.assertEqual(len(calls), 1)

    def test_event_remains_active_for_four_ticks_then_moves_to_history(self):
        spots = {(20, 20): 0.95}
        service = self.make_service(risk_grid(spots=spots), generation_chance=1.0)
        service.reset(42)
        service.advance(42, 1)
        original_id = service.snapshot(1).active_events[0].id
        for tick in range(2, EVENT_LIFETIME_TICKS + 1):
            service.advance(42, tick)
            self.assertEqual(service.snapshot(tick).active_events[0].id, original_id)
            self.assertEqual(service.snapshot(tick).historical_events, [])
        service.advance(42, EVENT_LIFETIME_TICKS + 1)
        snapshot = service.snapshot(EVENT_LIFETIME_TICKS + 1)
        resolved = next(event for event in snapshot.historical_events if event.id == original_id)
        self.assertEqual(resolved.status, "resolved")
        self.assertEqual(resolved.resolved_tick, EVENT_LIFETIME_TICKS + 1)

    def test_severity_formula_and_event_value_ranges(self):
        self.assertEqual(classify_severity(0.4, 0.4), "low")
        self.assertEqual(classify_severity(0.6, 0.5), "moderate")
        self.assertEqual(classify_severity(0.8, 0.5), "high")
        self.assertEqual(classify_severity(1.0, 1.0), "critical")
        service = self.make_service()
        service.reset(42)
        service.advance(42, 1)
        event = service.snapshot(1).active_events[0]
        self.assertGreaterEqual(event.risk_probability, RISK_THRESHOLD)
        self.assertTrue(0.0 <= event.intensity <= 1.0)
        self.assertEqual(event.data_source, "synthetic_simulation")
        with self.assertRaises(ValueError):
            ThreatEvent(
                id="invalid", world_seed=42, x=0, y=0, detected_tick=1,
                risk_probability=1.1, intensity=0.5, severity="high", status="active",
            )

    def test_generation_chance_is_documented_and_configurable(self):
        self.assertEqual(EVENT_GENERATION_CHANCE, 0.08)
        with self.assertRaises(ValueError):
            ThreatEventService(generation_chance=1.1)


class SimulationEventIntegrationTests(unittest.TestCase):
    def test_start_and_pause_do_not_progress_events_and_reset_reproduces(self):
        service = ThreatEventService(
            lambda _seed, _width, _height: risk_grid(default=0.8), generation_chance=1.0
        )
        engine = SimulationEngine(event_service=service)
        engine.tick()
        first = engine.event_snapshot()
        self.assertEqual(first.current_tick, 1)
        self.assertEqual(len(first.active_events), 1)

        engine.start()
        self.assertEqual(engine.event_snapshot(), first)
        engine.pause()
        self.assertEqual(engine.event_snapshot(), first)
        self.assertEqual(engine.state().tick, 1)

        engine.reset()
        self.assertEqual(engine.event_snapshot().active_events, [])
        self.assertEqual(engine.event_snapshot().historical_events, [])
        engine.tick()
        self.assertEqual(engine.event_snapshot(), first)

    def test_engine_advances_event_service_once_per_tick(self):
        service = ThreatEventService(
            lambda _seed, _width, _height: risk_grid(default=0.8), generation_chance=1.0
        )
        engine = SimulationEngine(event_service=service)
        self.assertEqual(engine.tick().tick, 1)
        self.assertEqual(engine.event_snapshot().current_tick, 1)
        self.assertEqual(len(engine.event_snapshot().active_events), 1)
        self.assertEqual(engine.tick().tick, 2)
        self.assertEqual(len(engine.event_snapshot().active_events), 2)


if __name__ == "__main__":
    unittest.main()
