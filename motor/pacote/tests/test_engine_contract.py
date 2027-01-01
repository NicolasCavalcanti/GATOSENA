"""Public engine contract, immutable response and archived forecast tests."""
from __future__ import annotations

import csv
import json
import os
from pathlib import Path
import tempfile
import unittest

from payday_engine.engine import Engine, validate_request


ROOT = Path(__file__).resolve().parents[1]
ASSETS = Path(os.environ.get("PAYDAY_ENGINE_TEST_ASSETS", ROOT / "assets"))


class EngineContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.engine = Engine(ASSETS)
        cls.base = {
            "contest": 3100, "draw_date": "2027-01-01", "mode": "replay",
            "method": "consensus", "ticket_size": 20,
        }

    def test_archived_twenty_selections(self):
        expected = {
            "ensemble": [4, 5, 10, 11, 16, 17, 23, 25, 32, 33, 34, 35, 37, 41, 43, 44, 46, 51, 53, 54],
            "ridge": [1, 5, 6, 8, 10, 11, 14, 16, 23, 25, 36, 41, 43, 44, 50, 51, 52, 53, 54, 56],
            "consensus": [1, 4, 5, 10, 11, 14, 16, 17, 23, 25, 33, 34, 41, 43, 44, 51, 52, 53, 54, 56],
        }
        for method, numbers in expected.items():
            with self.subTest(method=method):
                out = self.engine.predict({**self.base, "method": method})
                self.assertEqual(out["selected_numbers"], numbers)
                json.dumps(out, allow_nan=False)
                self.assertFalse(out["metadata"]["forecast_recomputed_from_weights"])

    def test_archived_nine_selections(self):
        for method, expected in {
            "ensemble": [5, 10, 11, 16, 23, 33, 34, 51, 53],
            "ridge": [5, 11, 14, 16, 41, 44, 52, 54, 56],
        }.items():
            with self.subTest(method=method):
                out = self.engine.predict({**self.base, "method": method, "ticket_size": 9})
                self.assertEqual(out["selected_numbers"], expected)

    def test_previous_seven_uses_two_nine_number_candidates(self):
        out = self.engine.predict({**self.base, "ticket_size": 7, "candidate_size": 9})
        self.assertEqual(out["selected_numbers"], [5, 10, 11, 16, 33, 52, 54])
        self.assertEqual(out["decision"]["input_list_size"], 9)
        for component in out["candidate_decisions"].values():
            self.assertEqual(len(component["selected_numbers"]), 9)
        default = self.engine.predict({**self.base, "ticket_size": 7})
        self.assertEqual(default["decision"]["input_list_size"], 7)

    def test_joint_probability_semantics(self):
        for method in ("uniform", "ridge", "consensus"):
            with self.subTest(method=method):
                out = self.engine.predict({**self.base, "method": method})
                self.assertIsNone(out["model_joint_probability"])
        out = self.engine.predict({**self.base, "method": "ensemble"})
        self.assertAlmostEqual(out["model_joint_probability"], 0.0007950465780169408, places=16)
        self.assertFalse(out["metadata"]["real_world_predictive_advantage_established"])

    def test_replay_cannot_change_saved_date_or_contest(self):
        for update in ({"draw_date": "2027-01-02"}, {"contest": 3099}, {"contest": 3101}):
            with self.subTest(update=update), self.assertRaises(ValueError):
                self.engine.predict({**self.base, **update})

    def test_impossible_consensus_reduction_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "common numbers"):
            self.engine.predict({**self.base, "ticket_size": 6, "candidate_size": 20})

    def test_strict_request_contract(self):
        bad_updates = (
            {"ticket_size": True}, {"ticket_size": 20.0}, {"ticket_size": "20"},
            {"ticket_size": 5}, {"ticket_size": 21}, {"contest": 3100.0},
            {"draw_date": "20270101"}, {"draw_date": "2027-02-30"},
            {"mode": "latest"}, {"method": "x"}, {"method": []},
            {"candidate_size": 19}, {"price_per_simple_cents": 600},
            {"price_per_simple_cents": None, "price_as_of": None},
            {"history_path": "/untrusted/request/path.csv"},
        )
        for update in bad_updates:
            with self.subTest(update=update), self.assertRaises((ValueError, TypeError)):
                validate_request({**self.base, **update})
        for request in (None, [], {"contest": 3100}):
            with self.subTest(request=request), self.assertRaises((ValueError, TypeError)):
                validate_request(request)

    def test_output_changes_do_not_mutate_cached_ridge(self):
        # Snapshot Ridge is the real fitted path and caches its model response.
        request = {**self.base, "mode": "snapshot", "method": "ridge"}
        engine = Engine(ASSETS)
        first = engine.predict(request)
        expected = json.dumps(first, sort_keys=True, allow_nan=False)
        first["selected_numbers"][0] = 60
        first["model_marginals"][0] = 0.999
        first["metadata"]["ridge"]["ridge_alpha"] = -123
        second = engine.predict(request)
        self.assertEqual(json.dumps(second, sort_keys=True, allow_nan=False), expected)

    def test_missing_history_fails_before_any_prediction(self):
        with tempfile.TemporaryDirectory() as temp:
            with self.assertRaises(FileNotFoundError):
                Engine(ASSETS, history_path=Path(temp) / "missing.csv")

    def test_gap_and_changed_history_are_rejected(self):
        with (ASSETS / "data/history.csv").open(newline="", encoding="utf-8") as handle:
            reader = csv.DictReader(handle)
            fields, rows = reader.fieldnames, list(reader)
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / "history.csv"
            with path.open("w", newline="", encoding="utf-8") as handle:
                writer = csv.DictWriter(handle, fields)
                writer.writeheader()
                writer.writerows(rows[:5] + rows[6:])
            with self.assertRaisesRegex(ValueError, "history must be complete"):
                Engine(ASSETS, history_path=path)
            changed = [dict(row) for row in rows]
            original = {int(changed[0][f"n{i}"]) for i in range(1, 7)}
            changed[0]["n1"] = str(next(n for n in range(1, 61) if n not in original))
            with path.open("w", newline="", encoding="utf-8") as handle:
                writer = csv.DictWriter(handle, fields)
                writer.writeheader()
                writer.writerows(changed)
            engine = Engine(ASSETS, history_path=path)
            with self.assertRaisesRegex(ValueError, "different histories"):
                engine.predict(self.base)
            with self.assertRaisesRegex(ValueError, "different histories"):
                engine.predict({**self.base, "mode": "snapshot", "method": "ensemble"})


if __name__ == "__main__":
    unittest.main()
