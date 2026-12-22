"""Synthetic spatial sensor fields and cached sandworm risk predictions.

Every sensor field and every returned score is simulated. Nothing in this
module is a real sensor reading, event observation, or scientific risk claim.
"""
from __future__ import annotations

import math
from functools import lru_cache
from typing import TypeAlias

import numpy as np

from app.sandworm_modeling import FEATURES, GRADIENT_BOOSTING_CONFIG, get_gradient_boosting_bundle
from app.synthetic_sandworm_data import Observation

SensorGrid: TypeAlias = dict[str, tuple[tuple[float | int, ...], ...]]
RiskGrid: TypeAlias = tuple[tuple[float, ...], ...]


def _lattice_value(seed: int, channel: int, x: int, y: int) -> float:
    """Stable integer hash converted to a repeatable lattice value in [0, 1)."""
    value = (seed & 0xFFFFFFFF) ^ (channel * 0x9E3779B9) ^ (x * 0x85EBCA6B) ^ (y * 0xC2B2AE35)
    value &= 0xFFFFFFFF
    value ^= value >> 16
    value = (value * 0x7FEB352D) & 0xFFFFFFFF
    value ^= value >> 15
    value = (value * 0x846CA68B) & 0xFFFFFFFF
    value ^= value >> 16
    return value / 4294967296


def _smooth_noise(seed: int, channel: int, x: float, y: float, spacing: float) -> float:
    gx, gy = x / spacing, y / spacing
    ix, iy = math.floor(gx), math.floor(gy)
    tx, ty = gx - ix, gy - iy
    tx = tx * tx * (3 - 2 * tx)
    ty = ty * ty * (3 - 2 * ty)
    a = _lattice_value(seed, channel, ix, iy)
    b = _lattice_value(seed, channel, ix + 1, iy)
    c = _lattice_value(seed, channel, ix, iy + 1)
    d = _lattice_value(seed, channel, ix + 1, iy + 1)
    upper = a + (b - a) * tx
    lower = c + (d - c) * tx
    return upper + (lower - upper) * ty


def _spatial_value(seed: int, channel: int, x: int, y: int, width: int, height: int) -> float:
    """Blend broad, medium, and local seeded fields into a spatially smooth value."""
    sx = x * 40.0 / width
    sy = y * 40.0 / height
    return (
        0.55 * _smooth_noise(seed, channel, sx, sy, 14.0)
        + 0.30 * _smooth_noise(seed, channel, sx, sy, 6.5)
        + 0.15 * _smooth_noise(seed, channel, sx, sy, 3.0)
    )


def _rank_map(field: list[float], reference_values: list[float]) -> list[float]:
    ordered_reference = sorted(float(value) for value in reference_values)
    order = sorted(range(len(field)), key=field.__getitem__)
    result = [0.0] * len(field)
    for rank, index in enumerate(order):
        quantile_index = round(rank * (len(ordered_reference) - 1) / max(1, len(order) - 1))
        result[index] = ordered_reference[quantile_index]
    return result


def generate_spatial_sensor_fields(
    seed: int,
    width: int,
    height: int,
    reference_rows: tuple[Observation, ...] | list[Observation] | None = None,
) -> SensorGrid:
    """Create deterministic, spatially coherent *simulated* sensor inputs.

    Smooth fields are rank-mapped to the empirical marginals of the existing
    synthetic generator. Vibration retains its generated relationship to
    seismic activity. Rank mapping preserves ranges and broad distributions;
    it does not make these synthetic fields scientifically realistic.
    """
    if width <= 0 or height <= 0:
        raise ValueError("width and height must be positive")
    rows = reference_rows if reference_rows is not None else tuple(generate_reference_rows())
    count = width * height
    spatial = {
        name: [_spatial_value(seed, channel, x, y, width, height) for y in range(height) for x in range(width)]
        for channel, name in enumerate(FEATURES)
    }
    seismic = _rank_map(spatial["seismic_activity"], [row["seismic_activity"] for row in rows])
    # The generator creates vibration as .68 * seismic + .32 * an independent
    # beta-distributed residual. Rank-map that residual, then retain the blend.
    residuals = [
        max(0.0, min(1.0, (float(row["vibration_intensity"]) - .68 * float(row["seismic_activity"])) / .32))
        for row in rows
    ]
    residual = _rank_map(spatial["vibration_intensity"], residuals)
    vibration = [max(0.0, min(1.0, .68 * seismic[i] + .32 * residual[i])) for i in range(count)]
    fields: dict[str, list[float | int]] = {
        "seismic_activity": seismic,
        "vibration_intensity": vibration,
        "surface_temperature": _rank_map(spatial["surface_temperature"], [row["surface_temperature"] for row in rows]),
        "wind_speed": _rank_map(spatial["wind_speed"], [row["wind_speed"] for row in rows]),
        "distance_from_last_event": _rank_map(spatial["distance_from_last_event"], [row["distance_from_last_event"] for row in rows]),
    }
    activity_order = sorted(range(count), key=spatial["recent_activity"].__getitem__)
    active_count = round(sum(int(row["recent_activity"]) for row in rows) / len(rows) * count)
    recent = [0] * count
    if active_count:
        for index in activity_order[-active_count:]:
            recent[index] = 1
    fields["recent_activity"] = recent
    return {
        name: tuple(tuple(fields[name][y * width:(y + 1) * width]) for y in range(height))
        for name in FEATURES
    }


def generate_reference_rows() -> list[Observation]:
    """Get the existing default synthetic sample used to train the model."""
    from app.synthetic_sandworm_data import generate_synthetic_dataset

    return generate_synthetic_dataset()


@lru_cache(maxsize=16)
def predict_risk_grid(seed: int, width: int = 40, height: int = 40) -> RiskGrid:
    """Batch-score one deterministic grid and cache its immutable probability matrix."""
    bundle = get_gradient_boosting_bundle()
    sensors = generate_spatial_sensor_fields(seed, width, height, bundle.feature_reference_rows)
    matrix = np.asarray(
        [[float(sensors[name][y][x]) for name in FEATURES] for y in range(height) for x in range(width)],
        dtype=float,
    )
    probabilities = bundle.model.predict_proba(matrix)[:, 1]
    return tuple(
        tuple(round(float(probabilities[y * width + x]), 6) for x in range(width))
        for y in range(height)
    )
