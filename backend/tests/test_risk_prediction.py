import math
import unittest

from fastapi.testclient import TestClient

from app.api.risk import get_risk_map
from app.main import app
from app.risk_prediction import generate_spatial_sensor_fields, predict_risk_grid
from app.sandworm_modeling import (
    FEATURES,
    GRADIENT_BOOSTING_CONFIG,
    get_gradient_boosting_bundle,
)
from app.synthetic_sandworm_data import FEATURE_RANGES


class RiskPredictionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bundle = get_gradient_boosting_bundle()

    def test_selected_model_configuration_and_training_partition(self):
        self.assertEqual(
            GRADIENT_BOOSTING_CONFIG,
            {
                "n_estimators": 150,
                "learning_rate": 0.05,
                "max_depth": 3,
                "min_samples_leaf": 5,
                "random_state": 42,
            },
        )
        self.assertEqual(self.bundle.training_rows, 4_000)
        self.assertEqual(self.bundle.held_out_rows, 1_000)
        self.assertEqual(len(self.bundle.feature_reference_rows), 4_000)
        self.assertEqual(self.bundle.model.n_estimators, 150)
        self.assertEqual(self.bundle.model.random_state, 42)
        self.assertEqual(self.bundle.model.n_features_in_, len(FEATURES))
        self.assertIs(get_gradient_boosting_bundle(), self.bundle)

    def test_spatial_fields_are_reproducible_coherent_and_in_range(self):
        first = generate_spatial_sensor_fields(42, 40, 40, self.bundle.feature_reference_rows)
        repeated = generate_spatial_sensor_fields(42, 40, 40, self.bundle.feature_reference_rows)
        other_seed = generate_spatial_sensor_fields(43, 40, 40, self.bundle.feature_reference_rows)
        self.assertEqual(set(first), set(FEATURES))
        self.assertEqual(first, repeated)
        self.assertNotEqual(first, other_seed)

        for name in FEATURES:
            self.assertEqual(len(first[name]), 40)
            self.assertTrue(all(len(row) == 40 for row in first[name]))
            low, high = FEATURE_RANGES[name]
            self.assertTrue(all(low <= value <= high for row in first[name] for value in row))
        self.assertTrue(
            all(value in (0, 1) for row in first["recent_activity"] for value in row)
        )
        # Smooth field construction should make nearby seismic readings
        # substantially more alike than readings at distant corners on average.
        near_delta = abs(first["seismic_activity"][20][20] - first["seismic_activity"][20][21])
        far_delta = abs(first["seismic_activity"][0][0] - first["seismic_activity"][39][39])
        self.assertLessEqual(near_delta, far_delta)

    def test_risk_grid_is_cached_and_contains_valid_probabilities(self):
        first = predict_risk_grid(42)
        repeated = predict_risk_grid(42)
        self.assertIs(first, repeated)
        self.assertEqual(len(first), 40)
        self.assertTrue(all(len(row) == 40 for row in first))
        self.assertTrue(
            all(math.isfinite(value) and 0 <= value <= 1 for row in first for value in row)
        )
        self.assertNotEqual(first, predict_risk_grid(43))

    def test_risk_and_existing_api_endpoints(self):
        client = TestClient(app)
        self.assertEqual(client.get("/api/health").status_code, 200)
        self.assertEqual(client.get("/api/world").status_code, 200)
        self.assertEqual(client.get("/api/simulation/state").status_code, 200)

        response = client.get("/api/risk", params={"seed": 42})
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertEqual(payload["seed"], 42)
        self.assertEqual((payload["width"], payload["height"]), (40, 40))
        self.assertEqual(payload["data_source"], "synthetic_simulation")
        self.assertEqual(payload["model"]["name"], "GradientBoostingClassifier")
        self.assertEqual(payload["model"]["threshold"], 0.4)
        self.assertEqual(len(payload["risk_probability"]), 40)
        self.assertTrue(all(len(row) == 40 for row in payload["risk_probability"]))
        self.assertEqual(response.json(), client.get("/api/risk", params={"seed": 42}).json())
        self.assertEqual(client.get("/api/risk", params={"seed": "invalid"}).status_code, 422)


if __name__ == "__main__":
    unittest.main()
