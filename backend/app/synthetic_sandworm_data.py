"""Synthetic sandworm-event demonstration data for early ML experiments.

This generator produces simulated examples only. The rows are not observations,
measurements, or evidence of real-world sandworms. Event labels are sampled from
an explicit probability rule documented in :func:`event_probability`.
"""
from __future__ import annotations

import math
import random
from collections.abc import Mapping, Sequence
from typing import TypeAlias

FeatureValue: TypeAlias = float | int
Observation: TypeAlias = dict[str, FeatureValue]

FEATURE_RANGES: dict[str, tuple[float, float]] = {
    "seismic_activity": (0.0, 1.0),
    "vibration_intensity": (0.0, 1.0),
    "surface_temperature": (-10.0, 60.0),  # degrees Celsius
    "wind_speed": (0.0, 80.0),  # kilometres per hour
    "recent_activity": (0.0, 1.0),
    "distance_from_last_event": (0.0, 50.0),  # kilometres
}
TARGET_COLUMN = "sandworm_event"
DEFAULT_OBSERVATIONS = 5_000
DEFAULT_SEED = 20_260_301


def event_probability(observation: Mapping[str, FeatureValue]) -> float:
    """Return the synthetic event probability for one simulated observation.

    A logistic score weights seismic activity, vibration, recent disturbance,
    and proximity to a prior event positively. Temperatures near 32 C and
    moderate winds near 22 km/h modestly increase suitability. These weights
    are illustrative assumptions, not fitted scientific relationships.
    """
    seismic = float(observation["seismic_activity"])
    vibration = float(observation["vibration_intensity"])
    temperature = float(observation["surface_temperature"])
    wind = float(observation["wind_speed"])
    recent = float(observation["recent_activity"])
    distance = float(observation["distance_from_last_event"])

    thermal_suitability = math.exp(-((temperature - 32.0) / 18.0) ** 2)
    wind_suitability = math.exp(-((wind - 22.0) / 28.0) ** 2)
    proximity = math.exp(-distance / 22.0)
    logit = (
        -4.2
        + 3.4 * seismic
        + 3.0 * vibration
        + 1.55 * recent
        + 1.2 * proximity
        + 0.8 * thermal_suitability
        + 0.45 * wind_suitability
    )
    return 1.0 / (1.0 + math.exp(-logit))


def generate_synthetic_dataset(
    n_observations: int = DEFAULT_OBSERVATIONS,
    seed: int = DEFAULT_SEED,
) -> list[Observation]:
    """Generate reproducible synthetic observations and sampled binary labels.

    The fixed default seed makes repeated calls reproducible. Supply another
    seed to create a separate synthetic sample. At least 5,000 rows are
    required for the intended initial experiment. Labels are Bernoulli draws
    using :func:`event_probability`, so they have controlled randomness and
    are not a deterministic threshold on the feature values.
    """
    if n_observations < DEFAULT_OBSERVATIONS:
        raise ValueError(f"n_observations must be at least {DEFAULT_OBSERVATIONS}")

    rng = random.Random(seed)
    rows: list[Observation] = []
    for _ in range(n_observations):
        seismic = rng.betavariate(2.0, 4.5)
        vibration = min(1.0, max(0.0, 0.68 * seismic + 0.32 * rng.betavariate(2.2, 3.8)))
        observation: Observation = {
            "seismic_activity": round(seismic, 5),
            "vibration_intensity": round(vibration, 5),
            "surface_temperature": round(rng.uniform(-10.0, 60.0), 3),
            "wind_speed": round(rng.triangular(0.0, 80.0, 24.0), 3),
            "recent_activity": int(rng.random() < 0.24),
            "distance_from_last_event": round(rng.uniform(0.0, 50.0), 3),
        }
        observation[TARGET_COLUMN] = int(rng.random() < event_probability(observation))
        rows.append(observation)

    validate_dataset(rows)
    return rows


def validate_dataset(rows: Sequence[Mapping[str, FeatureValue]]) -> None:
    """Raise ``ValueError`` if a generated dataset violates its schema/ranges."""
    if len(rows) < DEFAULT_OBSERVATIONS:
        raise ValueError(f"dataset must contain at least {DEFAULT_OBSERVATIONS} rows")
    expected_columns = set(FEATURE_RANGES) | {TARGET_COLUMN}
    for row_number, row in enumerate(rows):
        if set(row) != expected_columns:
            raise ValueError(f"row {row_number} has missing or unexpected columns")
        for feature, (minimum, maximum) in FEATURE_RANGES.items():
            value = row[feature]
            if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
                raise ValueError(f"row {row_number} has invalid value for {feature}")
            if not minimum <= value <= maximum:
                raise ValueError(f"row {row_number} value for {feature} is out of range")
            if feature == "recent_activity" and value not in (0, 1):
                raise ValueError(f"row {row_number} recent_activity must be binary")
        target = row[TARGET_COLUMN]
        if isinstance(target, bool) or not isinstance(target, int) or target not in (0, 1):
            raise ValueError(f"row {row_number} has invalid {TARGET_COLUMN} target")
