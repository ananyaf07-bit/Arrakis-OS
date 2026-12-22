"""Train and evaluate baseline classifiers on synthetic sandworm observations.

Results measure how well models reproduce the synthetic label rule only. They
are not evidence of real-world predictive ability or sandworm activity.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from threading import Lock
from typing import Any

import numpy as np
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from app.synthetic_sandworm_data import (
    DEFAULT_SEED,
    TARGET_COLUMN,
    Observation,
    generate_synthetic_dataset,
)

FEATURES = (
    "seismic_activity",
    "vibration_intensity",
    "surface_temperature",
    "wind_speed",
    "recent_activity",
    "distance_from_last_event",
)
TEST_FRACTION = 0.2
SPLIT_RANDOM_STATE = 42
MODEL_RANDOM_STATE = 42
GRADIENT_BOOSTING_CONFIG = {
    "n_estimators": 150,
    "learning_rate": 0.05,
    "max_depth": 3,
    "min_samples_leaf": 5,
    "random_state": 42,
}


@dataclass(frozen=True)
class ModelEvaluation:
    """Held-out metrics and outputs for one fitted classifier."""

    precision: float
    recall: float
    f1: float
    roc_auc: float
    confusion_matrix: tuple[tuple[int, int], tuple[int, int]]
    probabilities: tuple[float, ...]
    predictions: tuple[int, ...]


@dataclass(frozen=True)
class TrainingResult:
    """Models and evaluation details from one reproducible split."""

    train_class_counts: dict[int, int]
    test_class_counts: dict[int, int]
    evaluations: dict[str, ModelEvaluation]
    feature_importances: dict[str, float]
    models: dict[str, Any]


@dataclass(frozen=True)
class GradientBoostingBundle:
    """Cached fitted model and the data provenance needed by risk prediction."""

    model: GradientBoostingClassifier
    training_rows: int
    held_out_rows: int
    feature_reference_rows: tuple[Observation, ...]


_gradient_boosting_bundle: GradientBoostingBundle | None = None
_gradient_boosting_lock = Lock()


def get_gradient_boosting_bundle() -> GradientBoostingBundle:
    """Train the selected model once per process on the seed-42 train split.

    The held-out seed-42 partition is deliberately never passed to ``fit``.
    A lock prevents simultaneous first requests from fitting duplicate models.
    """
    global _gradient_boosting_bundle
    if _gradient_boosting_bundle is None:
        with _gradient_boosting_lock:
            if _gradient_boosting_bundle is None:
                rows = generate_synthetic_dataset()
                x = np.asarray([[float(row[name]) for name in FEATURES] for row in rows], dtype=float)
                y = np.asarray([int(row[TARGET_COLUMN]) for row in rows], dtype=np.int64)
                row_indices = np.arange(len(rows))
                x_train, _, y_train, _, train_indices, _ = train_test_split(
                    x,
                    y,
                    row_indices,
                    test_size=TEST_FRACTION,
                    random_state=SPLIT_RANDOM_STATE,
                    stratify=y,
                )
                model = GradientBoostingClassifier(**GRADIENT_BOOSTING_CONFIG)
                model.fit(x_train, y_train)
                _gradient_boosting_bundle = GradientBoostingBundle(
                    model=model,
                    training_rows=len(y_train),
                    held_out_rows=len(y) - len(y_train),
                    feature_reference_rows=tuple(rows[int(index)] for index in train_indices),
                )
    return _gradient_boosting_bundle


def _class_counts(labels: np.ndarray) -> dict[int, int]:
    counts = Counter(int(label) for label in labels)
    return {label: counts.get(label, 0) for label in (0, 1)}


def _evaluate(model: Any, features: np.ndarray, labels: np.ndarray) -> ModelEvaluation:
    predictions = model.predict(features)
    probabilities = model.predict_proba(features)[:, 1]
    matrix = confusion_matrix(labels, predictions, labels=[0, 1])
    return ModelEvaluation(
        precision=float(precision_score(labels, predictions, zero_division=0)),
        recall=float(recall_score(labels, predictions, zero_division=0)),
        f1=float(f1_score(labels, predictions, zero_division=0)),
        roc_auc=float(roc_auc_score(labels, probabilities)),
        confusion_matrix=((int(matrix[0, 0]), int(matrix[0, 1])), (int(matrix[1, 0]), int(matrix[1, 1]))),
        probabilities=tuple(float(value) for value in probabilities),
        predictions=tuple(int(value) for value in predictions),
    )


def train_and_evaluate(
    rows: list[Observation] | None = None,
    *,
    data_seed: int = DEFAULT_SEED,
    split_random_state: int = SPLIT_RANDOM_STATE,
) -> TrainingResult:
    """Fit Logistic Regression, Random Forest, and a majority baseline.

    The same 80/20 stratified held-out split is used for all models. Logistic
    Regression standardization is inside an sklearn Pipeline, so its scaler is
    fitted using training features only. Random Forest receives unscaled values.
    """
    dataset = generate_synthetic_dataset(seed=data_seed) if rows is None else rows
    x = np.asarray([[float(row[name]) for name in FEATURES] for row in dataset], dtype=float)
    y = np.asarray([int(row[TARGET_COLUMN]) for row in dataset], dtype=np.int64)
    x_train, x_test, y_train, y_test = train_test_split(
        x,
        y,
        test_size=TEST_FRACTION,
        random_state=split_random_state,
        stratify=y,
    )

    logistic = Pipeline(
        [
            ("scaler", StandardScaler()),
            ("classifier", LogisticRegression(max_iter=1_000, random_state=MODEL_RANDOM_STATE)),
        ]
    )
    forest = RandomForestClassifier(
        n_estimators=200,
        max_features="sqrt",
        random_state=MODEL_RANDOM_STATE,
        n_jobs=1,
    )
    majority = DummyClassifier(strategy="most_frequent")
    models: dict[str, Any] = {
        "logistic_regression": logistic,
        "random_forest": forest,
        "majority_baseline": majority,
    }
    evaluations: dict[str, ModelEvaluation] = {}
    for name, model in models.items():
        model.fit(x_train, y_train)
        evaluations[name] = _evaluate(model, x_test, y_test)

    return TrainingResult(
        train_class_counts=_class_counts(y_train),
        test_class_counts=_class_counts(y_test),
        evaluations=evaluations,
        feature_importances={name: float(value) for name, value in zip(FEATURES, forest.feature_importances_, strict=True)},
        models=models,
    )
