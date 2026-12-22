"""API for explicitly synthetic sandworm risk demonstration scores."""
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel

from app.risk_prediction import predict_risk_grid
from app.sandworm_modeling import GRADIENT_BOOSTING_CONFIG
from app.simulation.world import HEIGHT, WIDTH

router = APIRouter(prefix="/api/risk", tags=["synthetic risk"])


class RiskModelInfo(BaseModel):
    name: Literal["GradientBoostingClassifier"]
    n_estimators: int
    learning_rate: float
    max_depth: int
    min_samples_leaf: int
    random_state: int
    threshold: float


class RiskMapResponse(BaseModel):
    seed: int
    width: int
    height: int
    data_source: Literal["synthetic_simulation"]
    model: RiskModelInfo
    risk_probability: list[list[float]]


@router.get("", response_model=RiskMapResponse)
def get_risk_map(seed: int = 42) -> RiskMapResponse:
    """Return cached per-cell probabilities for a deterministic synthetic field."""
    return RiskMapResponse(
        seed=seed,
        width=WIDTH,
        height=HEIGHT,
        data_source="synthetic_simulation",
        model=RiskModelInfo(name="GradientBoostingClassifier", threshold=0.40, **GRADIENT_BOOSTING_CONFIG),
        risk_probability=[list(row) for row in predict_risk_grid(seed, WIDTH, HEIGHT)],
    )
