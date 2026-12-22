import unittest

import numpy as np

from app.sandworm_modeling import FEATURES, train_and_evaluate


class SandwormModelingTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.result = train_and_evaluate()

    def test_fixed_seed_training_is_reproducible(self):
        repeated = train_and_evaluate()
        self.assertEqual(self.result.train_class_counts, repeated.train_class_counts)
        self.assertEqual(self.result.test_class_counts, repeated.test_class_counts)
        for name, evaluation in self.result.evaluations.items():
            self.assertEqual(evaluation, repeated.evaluations[name])
        self.assertEqual(self.result.feature_importances, repeated.feature_importances)

    def test_all_models_train_and_have_valid_held_out_outputs(self):
        self.assertEqual(set(self.result.evaluations), {"logistic_regression", "random_forest", "majority_baseline"})
        self.assertEqual(sum(self.result.train_class_counts.values()), 4_000)
        self.assertEqual(sum(self.result.test_class_counts.values()), 1_000)
        for evaluation in self.result.evaluations.values():
            self.assertEqual(len(evaluation.probabilities), 1_000)
            self.assertEqual(len(evaluation.predictions), 1_000)
            self.assertTrue(all(0.0 <= probability <= 1.0 for probability in evaluation.probabilities))
            self.assertTrue(all(prediction in (0, 1) for prediction in evaluation.predictions))
            self.assertTrue(0.0 <= evaluation.roc_auc <= 1.0)
            self.assertTrue(0.0 <= evaluation.precision <= 1.0)
            self.assertTrue(0.0 <= evaluation.recall <= 1.0)
            self.assertTrue(0.0 <= evaluation.f1 <= 1.0)
            self.assertEqual(sum(sum(row) for row in evaluation.confusion_matrix), 1_000)

    def test_logistic_scaler_is_fitted_on_training_split(self):
        scaler = self.result.models["logistic_regression"].named_steps["scaler"]
        self.assertEqual(scaler.n_samples_seen_, 4_000)

    def test_random_forest_importances_cover_features_and_sum_to_one(self):
        self.assertEqual(set(self.result.feature_importances), set(FEATURES))
        self.assertTrue(all(value >= 0.0 for value in self.result.feature_importances.values()))
        self.assertAlmostEqual(sum(self.result.feature_importances.values()), 1.0, places=6)

    def test_held_out_split_is_stratified(self):
        train_rate = self.result.train_class_counts[1] / 4_000
        test_rate = self.result.test_class_counts[1] / 1_000
        self.assertLess(abs(train_rate - test_rate), .01)


if __name__ == "__main__":
    unittest.main()
