"""Typed models for explicitly simulated environmental threat events."""
from typing import Literal

from pydantic import BaseModel, Field, model_validator


class ThreatEvent(BaseModel):
    """A reproducible simulated activity alert, not evidence of a real event."""

    id: str = Field(min_length=1)
    world_seed: int
    x: int = Field(ge=0)
    y: int = Field(ge=0)
    detected_tick: int = Field(ge=1)
    risk_probability: float = Field(ge=0.0, le=1.0)
    intensity: float = Field(ge=0.0, le=1.0)
    severity: Literal["low", "moderate", "high", "critical"]
    status: Literal["active", "resolved"]
    resolved_tick: int | None = Field(default=None, ge=1)
    data_source: Literal["synthetic_simulation"] = "synthetic_simulation"

    @model_validator(mode="after")
    def validate_resolution(self) -> "ThreatEvent":
        if self.status == "active" and self.resolved_tick is not None:
            raise ValueError("active events cannot have a resolved_tick")
        if self.status == "resolved" and self.resolved_tick is None:
            raise ValueError("resolved events must have a resolved_tick")
        if self.resolved_tick is not None and self.resolved_tick < self.detected_tick:
            raise ValueError("resolved_tick cannot precede detected_tick")
        return self


class ThreatEventSnapshot(BaseModel):
    """Active and historical simulated events at one simulation tick."""

    current_tick: int = Field(ge=0)
    world_seed: int
    data_source: Literal["synthetic_simulation"] = "synthetic_simulation"
    active_events: list[ThreatEvent]
    historical_events: list[ThreatEvent]
