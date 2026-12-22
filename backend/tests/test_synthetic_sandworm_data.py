import unittest
import math

from app.synthetic_sandworm_data import (
    DEFAULT_OBSERVATIONS,
    FEATURE_RANGES,
    TARGET_COLUMN,
    event_probability,
    generate_synthetic_dataset,
    validate_dataset,
)


class SyntheticSandwormDataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.rows = generate_synthetic_dataset()

    def test_default_size_schema_ranges_and_binary_target(self):
        self.assertEqual(len(self.rows), DEFAULT_OBSERVATIONS)
        expected = set(FEATURE_RANGES) | {TARGET_COLUMN}
        counts = {0: 0, 1: 0}
        for row in self.rows:
            self.assertEqual(set(row), expected)
            for feature, (minimum, maximum) in FEATURE_RANGES.items():
                self.assertIsInstance(row[feature], (float, int))
                self.assertGreaterEqual(row[feature], minimum)
                self.assertLessEqual(row[feature], maximum)
            self.assertIn(row[TARGET_COLUMN], (0, 1))
            counts[row[TARGET_COLUMN]] += 1
        self.assertGreater(counts[0], 0)
        self.assertGreater(counts[1], 0)
        validate_dataset(self.rows)

    def test_generation_is_reproducible_and_seed_sensitive(self):
        self.assertEqual(self.rows, generate_synthetic_dataset(seed=20_260_301))
        self.assertNotEqual(self.rows, generate_synthetic_dataset(seed=20_260_302))

    def test_probability_rule_is_monotonic_for_key_signals(self):
        baseline = {"seismic_activity": .2, "vibration_intensity": .2, "surface_temperature": 32, "wind_speed": 22, "recent_activity": 0, "distance_from_last_event": 35}
        stronger = {**baseline, "seismic_activity": .8, "vibration_intensity": .8, "recent_activity": 1, "distance_from_last_event": 2}
        self.assertGreater(event_probability(stronger), event_probability(baseline))

    def test_validator_rejects_missing_range_and_nonbinary_values(self):
        valid = self.rows[0].copy()
        missing = valid.copy(); del missing["wind_speed"]
        with self.assertRaises(ValueError): validate_dataset([missing] * DEFAULT_OBSERVATIONS)
        out_of_range = valid.copy(); out_of_range["seismic_activity"] = 2.0
        with self.assertRaises(ValueError): validate_dataset([out_of_range] * DEFAULT_OBSERVATIONS)
        invalid_target = valid.copy(); invalid_target[TARGET_COLUMN] = 2
        with self.assertRaises(ValueError): validate_dataset([invalid_target] * DEFAULT_OBSERVATIONS)
        missing_value = valid.copy(); missing_value["wind_speed"] = math.nan
        with self.assertRaises(ValueError): validate_dataset([missing_value] * DEFAULT_OBSERVATIONS)

    def test_dataset_size_requirement_is_enforced(self):
        with self.assertRaises(ValueError):
            generate_synthetic_dataset(DEFAULT_OBSERVATIONS - 1)


if __name__ == "__main__":
    unittest.main()
