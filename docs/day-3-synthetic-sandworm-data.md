# Day 3 synthetic sandworm data

`backend/app/synthetic_sandworm_data.py` creates deterministic demonstration
rows for an initial ML experiment. It is synthetic data only: it contains no
real environmental observations and is not evidence that sandworms exist.

The default call to `generate_synthetic_dataset()` returns 5,000 rows using a
fixed seed. Each row has seismic activity, vibration intensity, surface
temperature, wind speed, recent activity, distance from the last event, and a
binary `sandworm_event` target. Use a different explicit seed to generate a
separate reproducible sample.

Labels are Bernoulli samples from a documented logistic simulation rule.
Seismic activity, vibration intensity, recent disturbance, and proximity to a
prior event raise event probability. Temperature suitability near 32 C and
moderate wind near 22 km/h contribute smaller positive effects. Random feature
sampling and the Bernoulli draw keep the labels probabilistic rather than
perfectly determined by a threshold. These choices are illustrative synthetic
assumptions, not fitted or validated scientific claims.

Example (from the `backend` directory):

```python
from app.synthetic_sandworm_data import generate_synthetic_dataset

rows = generate_synthetic_dataset()
```

## Initial model experiment

`backend/app/sandworm_modeling.py` provides `train_and_evaluate()`. It makes an
80/20 stratified train/test split with a fixed state, then evaluates Logistic
Regression, Random Forest, and a majority-class baseline on the same held-out
test rows. Scaling is included in the Logistic Regression pipeline and is fit
only on the training partition; Random Forest uses the original feature scales.
The returned results include precision, recall, F1, ROC-AUC, confusion matrices,
class counts, and Random Forest feature importances.

These scores only measure how well models recover labels produced by the
synthetic generator. The generator uses arbitrary illustrative assumptions,
not scientific observations. Seismic activity and vibration are intentionally
correlated. Therefore model performance and feature importance describe this
synthetic dataset and do not imply real-world predictive ability or causation.

## Synthetic spatial risk API

`GET /api/risk?seed=42` returns a 40 by 40 matrix of simulated model
probabilities. The service fits the selected Gradient Boosting model once per
backend process using only the 80% training partition from the fixed seed-42
split, then reuses it. Each risk request creates deterministic, spatially
coherent simulated sensor fields keyed by world seed and scores all cells in a
single batch. Continuous fields are rank-mapped to empirical feature values
from the existing synthetic generator, and vibration retains its seismic
relationship. This preserves documented ranges and creates smooth map
structure; it does not make readings or outputs scientifically realistic.

The endpoint labels its source `synthetic_simulation`. Returned values are
synthetic model probabilities, not measured threat levels or evidence of real
sandworms.
