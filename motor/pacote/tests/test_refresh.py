"""Contract tests for refresh validation; no training is required by these tests."""
from copy import deepcopy
from datetime import date, timedelta
import json
from pathlib import Path
import tempfile
import unittest

import numpy as np

from payday_engine.refresh import _prepare, refit_snapshot


class RefreshValidationTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.template = self.root / "template"
        self.template.mkdir()
        self.y = np.zeros((200, 60))
        for i in range(200):
            self.y[i, (np.arange(6) + i) % 60] = 1
        self.dates = [(date(2020, 1, 1) + timedelta(days=i)).isoformat() for i in range(200)]
        self.card = {
            "model_names": ["uniform", "bayes_frequency", "reservoir", "nhits_adapted", "markov_switching"],
            "draw_size": 6, "fit_through_contest": 200, "fit_through_date": self.dates[-1],
            "model_configs": {
                "bayes_frequency": {"prior_strength": 10000},
                "markov_switching": {"n_states": 2, "emission_prior_strength": 3000, "max_iter": 15, "seed": 20261228},
                "reservoir": {"burn_in": 100},
                "nhits_adapted": {"config": {"lookback": 64, "horizon": 3}, "shrink": .05},
                "adaptive_ensemble": {"eta": .05, "prior_uniform": .8, "share": .001},
            },
        }
        self._save_card()
        (self.template / "nhits_calibration.json").write_text(json.dumps({
            "logit_shrink": .05, "checkpoint_contains_raw_logits": True,
            "selected_on_validation_only": True}), encoding="utf-8")
        np.savez_compressed(self.template / "observed_history.npz", targets=self.y,
                            dates=np.asarray(self.dates), contests=np.arange(1, 201),
                            exogenous=np.zeros((200, 10)))

    def _save_card(self):
        (self.template / "model_card.json").write_text(json.dumps(self.card), encoding="utf-8")

    def tearDown(self):
        self.temporary.cleanup()

    def test_accepts_identical_history_or_strict_append(self):
        result = _prepare(self.y, self.dates, self.template, "a" * 64)
        np.testing.assert_array_equal(result[0], self.y)
        y = np.vstack([self.y, self.y[-1]])
        days = [*self.dates, "2020-07-19"]
        result = _prepare(y, days, self.template, None)
        self.assertEqual(len(result[0]), 201)

    def test_rejects_changed_or_missing_past(self):
        changed = self.y.copy()
        changed[10] = np.roll(changed[10], 10)
        for y, days in [(changed, self.dates), (self.y[:-1], self.dates[:-1])]:
            with self.subTest(rows=len(y)), self.assertRaises(ValueError):
                _prepare(y, days, self.template, None)

    def test_rejects_incomplete_invalid_and_nonfinite_outcomes(self):
        invalid = [self.y[:, :-1], self.y.copy(), self.y.copy()]
        invalid[1][0, 0] = np.nan
        invalid[2][0, 7] = 1
        for y in invalid:
            with self.subTest(shape=y.shape), self.assertRaises(ValueError):
                _prepare(y, self.dates, self.template, None)

    def test_rejects_changed_date_or_noncanonical_date(self):
        for replacement in ["2020-01-02", "20200101", "2020-01-01T12:00:00"]:
            days = self.dates.copy()
            days[0] = replacement
            with self.subTest(replacement=replacement), self.assertRaises(ValueError):
                _prepare(self.y, days, self.template, None)

    def test_rejects_invalid_source_hash(self):
        for value in [True, 14, "a" * 63, "z" * 64]:
            with self.subTest(value=value), self.assertRaises(ValueError):
                _prepare(self.y, self.dates, self.template, value)

    def test_rejects_inconsistent_card_or_calibration(self):
        for key, value in [("fit_through_contest", 201), ("fit_through_date", "2020-07-20")]:
            saved = deepcopy(self.card)
            self.card[key] = value
            self._save_card()
            with self.subTest(key=key), self.assertRaises(ValueError):
                _prepare(self.y, self.dates, self.template, None)
            self.card = saved
        self.card["model_configs"]["nhits_adapted"]["shrink"] = .1
        self._save_card()
        with self.assertRaises(ValueError):
            _prepare(self.y, self.dates, self.template, None)

    def test_existing_output_is_not_touched(self):
        output = self.root / "already_exists"
        output.mkdir()
        sentinel = output / "keep.txt"
        sentinel.write_text("keep")
        with self.assertRaises(FileExistsError):
            refit_snapshot(self.y, self.dates, template_snapshot=self.template, output_directory=output)
        self.assertEqual(sentinel.read_text(), "keep")
        self.assertEqual(list(output.iterdir()), [sentinel])

    def test_failed_validation_creates_no_output(self):
        output = self.root / "new_output"
        invalid = self.y.copy()
        invalid[0] = 0
        with self.assertRaises(ValueError):
            refit_snapshot(invalid, self.dates, template_snapshot=self.template, output_directory=output)
        self.assertFalse(output.exists())
        self.assertFalse((self.root / ".new_output.refresh.lock").exists())


if __name__ == "__main__":
    unittest.main()
