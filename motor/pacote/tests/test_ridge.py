"""Regression and boundary tests for the frozen Ridge integration.

Run from the delivered package with ``PYTHONPATH=src python -m unittest
discover -s tests``. The two environment paths are only for development against
the original recovered experiment; delivered assets are the default.
"""
from __future__ import annotations

import csv
import json
import os
from pathlib import Path
import unittest

import numpy as np

from payday_engine.ridge import (
    coherent_probabilities,
    parameter_cutoff,
    predict_ridge,
    rank_marginals,
    validate_targets,
)


ROOT = Path(__file__).resolve().parents[1]


class RidgeProtocolTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        history = Path(os.environ.get(
            "PAYDAY_RIDGE_TEST_HISTORY", ROOT / "assets/data/history.csv"
        ))
        reference = Path(os.environ.get(
            "PAYDAY_RIDGE_TEST_REFERENCE", ROOT / "assets/forecasts/source_ridge.json"
        ))
        with history.open(newline="", encoding="utf-8-sig") as handle:
            rows = list(csv.DictReader(handle))
        numbers = np.array([[int(r[f"n{i}"]) for i in range(1, 7)] for r in rows])
        cls.targets = np.zeros((len(rows), 60), dtype=np.float64)
        cls.targets[np.arange(len(rows))[:, None], numbers - 1] = 1.0
        cls.reference = json.loads(reference.read_text())
        cls.result = predict_ridge(cls.targets, contest_number=3100, ticket_size=20)

    def test_reference_all_sixty_marginals(self):
        expected = np.zeros(60)
        for row in self.reference["ranking_all_numbers"]:
            expected[row["number"] - 1] = row["model_marginal_probability"]
        np.testing.assert_allclose(
            self.result["marginal_probabilities"], expected, rtol=0.0, atol=2e-13
        )

    def test_reference_twenty_and_nine(self):
        self.assertEqual(self.result["selected_numbers"], [
            1, 5, 6, 8, 10, 11, 14, 16, 23, 25, 36, 41, 43, 44, 50, 51, 52, 53, 54, 56
        ])
        nine = rank_marginals(
            self.result["marginal_probabilities"], contest_number=3100, ticket_size=9
        )
        self.assertEqual(nine["selected_numbers"], [5, 11, 14, 16, 41, 44, 52, 54, 56])
        self.assertEqual(nine["selected_numbers_ranked"], [5, 54, 52, 14, 16, 56, 11, 41, 44])

    def test_cutoff_is_fixed_cadence_not_current_full_fit(self):
        metadata = self.result["metadata"]
        self.assertEqual(metadata["parameter_training_last_contest"], 3079)
        self.assertEqual(metadata["feature_contests_latest_first"], [3099, 3098, 3097])
        self.assertEqual(metadata["parameter_training_first_contest"], 201)
        self.assertEqual(metadata["training_sample_count"], 2879)
        self.assertEqual(parameter_cutoff(2479), 2479)
        self.assertEqual(parameter_cutoff(2528), 2479)
        self.assertEqual(parameter_cutoff(2529), 2529)

    def test_after_fit_before_lags_does_not_leak_into_parameters(self):
        changed = self.targets.copy()
        changed[3084] = np.roll(changed[3084], 1)
        output = predict_ridge(changed, contest_number=3100, ticket_size=20)
        np.testing.assert_array_equal(
            self.result["marginal_probabilities"], output["marginal_probabilities"]
        )

    def test_latest_observation_is_an_actual_feature(self):
        changed = self.targets.copy()
        changed[-1] = np.roll(changed[-1], 1)
        output = predict_ridge(changed, contest_number=3100, ticket_size=20)
        self.assertGreater(np.max(np.abs(
            np.array(self.result["marginal_probabilities"]) - output["marginal_probabilities"]
        )), 1e-5)

    def test_json_and_probability_semantics(self):
        json.dumps(self.result, allow_nan=False)
        p = np.array(self.result["marginal_probabilities"])
        self.assertTrue(np.all((p >= 0.0) & (p <= 1.0)))
        self.assertAlmostEqual(float(p.sum()), 6.0, places=12)
        self.assertIsNone(self.result["model_joint_probability"])

    def test_reject_past_target_and_missing_intermediate_result(self):
        for contest in (3099, 3101):
            with self.subTest(contest=contest), self.assertRaises(ValueError):
                predict_ridge(self.targets, contest_number=contest)

    def test_ticket_size_and_contest_types(self):
        for size in (5, 21, 9.0, True):
            with self.subTest(size=size), self.assertRaises(ValueError):
                predict_ridge(self.targets, contest_number=3100, ticket_size=size)
        for contest in (3100.0, True, "3100"):
            with self.subTest(contest=contest), self.assertRaises(ValueError):
                predict_ridge(self.targets, contest_number=contest)

    def test_invalid_history_and_minimum(self):
        for value in (np.nan, np.inf, -1, 0.5):
            changed = self.targets.copy()
            changed[0, 0] = value
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_targets(changed)
        for changed in (self.targets[:2478], self.targets[:, :59], self.targets.ravel()):
            with self.subTest(shape=changed.shape), self.assertRaises(ValueError):
                validate_targets(changed)
        changed = self.targets.copy()
        changed[0] = 0
        with self.assertRaises(ValueError):
            validate_targets(changed)

    def test_input_is_not_modified(self):
        saved = self.targets.copy()
        predict_ridge(self.targets, contest_number=3100, ticket_size=6)
        np.testing.assert_array_equal(saved, self.targets)


class RidgeRankingTests(unittest.TestCase):
    def test_exact_ties_use_original_seed(self):
        p = np.full(60, 0.1)
        expected_tie = np.random.default_rng(
            np.random.SeedSequence([20261228, 3100])
        ).random(60)
        expected = (np.argsort(expected_tie)[:20] + 1).tolist()
        actual = rank_marginals(p, contest_number=3100, ticket_size=20)
        self.assertEqual(actual["selected_numbers_ranked"], expected)
        self.assertEqual(actual["selected_numbers"], sorted(expected))

    def test_coherence_preserves_ranks_and_six_mass(self):
        p = np.linspace(0.001, 0.7, 60)
        out = coherent_probabilities(p)
        self.assertAlmostEqual(float(out.sum()), 6.0, places=12)
        np.testing.assert_array_equal(np.argsort(p), np.argsort(out))

    def test_rank_rejects_invalid_marginals(self):
        for p in (np.full(60, 0.2), np.full(60, np.nan), np.full(59, 0.1)):
            with self.subTest(shape=p.shape), self.assertRaises(ValueError):
                rank_marginals(p, contest_number=3100)


if __name__ == "__main__":
    unittest.main()
