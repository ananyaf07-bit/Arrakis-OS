"""Deterministic, clustered desert world generation."""
from __future__ import annotations
import numpy as np

WIDTH = 40
HEIGHT = 40
MOVEMENT_COSTS = {"sand": 1, "dune": 2, "rock": 3}

def _smooth_noise(rng: np.random.Generator, size: int = 8) -> np.ndarray:
    """Upsample and smooth a seeded low-resolution field into broad regions."""
    coarse = rng.random((size, size))
    field = np.repeat(np.repeat(coarse, HEIGHT // size, axis=0), WIDTH // size, axis=1)
    for _ in range(4):
        field = (field + np.roll(field, 1, 0) + np.roll(field, -1, 0) + np.roll(field, 1, 1) + np.roll(field, -1, 1)) / 5
    return field

def generate_world(seed: int = 42) -> dict:
    """Create terrain and place entities on distinct non-rock cells."""
    rng = np.random.default_rng(seed)
    dunes, rocks = _smooth_noise(rng), _smooth_noise(rng)
    terrain = np.full((HEIGHT, WIDTH), "sand", dtype=object)
    terrain[dunes > 0.56] = "dune"
    terrain[rocks > 0.70] = "rock"
    available = [(x, y) for y in range(HEIGHT) for x in range(WIDTH) if terrain[y, x] != "rock"]
    rng.shuffle(available)
    def take(count: int) -> list[dict[str, int]]:
        return [{"x": int(x), "y": int(y)} for x, y in (available.pop() for _ in range(count))]
    settlements, spice_fields, water_stations = take(3), take(5), take(4)
    return {"width": WIDTH, "height": HEIGHT, "terrain": terrain.tolist(), "terrain_movement_costs": MOVEMENT_COSTS, "spice_fields": spice_fields, "settlements": settlements, "water_stations": water_stations, "seed": seed}
