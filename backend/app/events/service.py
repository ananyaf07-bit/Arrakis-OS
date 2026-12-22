"""Deterministic, sparse environmental event generation for the simulation."""
from __future__ import annotations

import random
from collections.abc import Callable
from threading import RLock

from app.events.models import ThreatEvent, ThreatEventSnapshot
from app.risk_prediction import RiskGrid, predict_risk_grid

RISK_THRESHOLD = 0.40
EVENT_GENERATION_CHANCE = 0.08  # One 8% generation roll per simulation tick.
SPATIAL_EXCLUSION_RADIUS = 4  # Euclidean distance in logical world cells.
EVENT_LIFETIME_TICKS = 4


def classify_severity(risk_probability: float, intensity: float) -> str:
    """Classify severity using a fictional weighted risk/intensity score.

    The score is 70% model probability and 30% simulated event intensity.
    Demonstration categories are low (<0.50), moderate (0.50–<0.65),
    high (0.65–<0.80), and critical (>=0.80). These are not real thresholds.
    """
    score = 0.70 * risk_probability + 0.30 * intensity
    if score < 0.50:
        return "low"
    if score < 0.65:
        return "moderate"
    if score < 0.80:
        return "high"
    return "critical"


RiskGridProvider = Callable[[int, int, int], RiskGrid]


class ThreatEventService:
    """Own sparse simulated alerts and advance them only by simulation tick.

    At most one event can be generated per tick. A four-cell Euclidean radius
    around each still-active event is excluded from candidate selection.
    """

    def __init__(
        self,
        risk_grid_provider: RiskGridProvider = predict_risk_grid,
        *,
        generation_chance: float = EVENT_GENERATION_CHANCE,
        exclusion_radius: int = SPATIAL_EXCLUSION_RADIUS,
    ) -> None:
        if not 0.0 <= generation_chance <= 1.0:
            raise ValueError("generation_chance must be between 0 and 1")
        if exclusion_radius < 0:
            raise ValueError("exclusion_radius cannot be negative")
        self._risk_grid_provider = risk_grid_provider
        self._generation_chance = generation_chance
        self._exclusion_radius = exclusion_radius
        self._lock = RLock()
        self._world_seed: int | None = None
        self._last_processed_tick = 0
        self._active: dict[str, ThreatEvent] = {}
        self._history: list[ThreatEvent] = []

    def reset(self, world_seed: int) -> None:
        """Clear both event collections and restart per-world tick tracking."""
        with self._lock:
            self._world_seed = world_seed
            self._last_processed_tick = 0
            self._active.clear()
            self._history.clear()

    def advance(self, world_seed: int, tick: int) -> None:
        """Process one tick once, expire old alerts, and maybe create one event.

        Repeated or older tick calls are no-ops. Engine calls are sequential;
        rejecting a skipped tick prevents silently inventing missed progression.
        """
        if tick < 1:
            raise ValueError("event processing requires a positive simulation tick")
        with self._lock:
            if self._world_seed != world_seed:
                self._reset_locked(world_seed)
            if tick <= self._last_processed_tick:
                return
            if tick != self._last_processed_tick + 1:
                raise ValueError("event ticks must advance one at a time")

            expired_ids = [
                event_id
                for event_id, event in self._active.items()
                if tick - event.detected_tick >= EVENT_LIFETIME_TICKS
            ]
            expired_set = set(expired_ids)
            remaining_active = [
                event for event_id, event in self._active.items() if event_id not in expired_set
            ]
            rng = random.Random(self._tick_seed(world_seed, tick))
            generated: ThreatEvent | None = None
            if rng.random() < self._generation_chance:
                generated = self._generate_one(world_seed, tick, rng, remaining_active)

            for event_id in expired_ids:
                event = self._active.pop(event_id)
                self._history.append(
                    event.model_copy(update={"status": "resolved", "resolved_tick": tick})
                )
            if generated is not None:
                self._active[generated.id] = generated
            self._last_processed_tick = tick

    def snapshot(self, current_tick: int) -> ThreatEventSnapshot:
        """Return detached Pydantic copies so callers cannot mutate service state."""
        with self._lock:
            if self._world_seed is None:
                raise RuntimeError("event service must be reset with a world seed before reading")
            return ThreatEventSnapshot(
                current_tick=current_tick,
                world_seed=self._world_seed,
                active_events=[event.model_copy(deep=True) for event in self._active.values()],
                historical_events=[event.model_copy(deep=True) for event in self._history],
            )

    def _reset_locked(self, world_seed: int) -> None:
        self._world_seed = world_seed
        self._last_processed_tick = 0
        self._active.clear()
        self._history.clear()

    def _generate_one(
        self,
        world_seed: int,
        tick: int,
        rng: random.Random,
        active_events: list[ThreatEvent],
    ) -> ThreatEvent | None:
        risk_grid = self._risk_grid_provider(world_seed, 40, 40)
        radius_squared = self._exclusion_radius * self._exclusion_radius
        candidates: list[tuple[int, int, float]] = []
        for y, row in enumerate(risk_grid):
            for x, probability in enumerate(row):
                if probability < RISK_THRESHOLD:
                    continue
                too_close = any(
                    (x - event.x) ** 2 + (y - event.y) ** 2 <= radius_squared
                    for event in active_events
                )
                if not too_close:
                    candidates.append((x, y, probability))
        if not candidates:
            return None

        x, y, risk_probability = rng.choices(
            candidates, weights=[candidate[2] for candidate in candidates], k=1
        )[0]
        intensity = rng.random()
        event_id = f"sim-{world_seed}-{tick}-{x}-{y}"
        return ThreatEvent(
            id=event_id,
            world_seed=world_seed,
            x=x,
            y=y,
            detected_tick=tick,
            risk_probability=risk_probability,
            intensity=intensity,
            severity=classify_severity(risk_probability, intensity),
            status="active",
        )

    @staticmethod
    def _tick_seed(world_seed: int, tick: int) -> int:
        """Mix seed and tick without Python's process-randomized hash()."""
        return (world_seed * 1_000_003 + tick * 97_409 + 0xA11A5) & 0xFFFFFFFFFFFFFFFF
