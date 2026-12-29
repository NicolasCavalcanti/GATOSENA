#!/usr/bin/env python3
"""Run portable delivery checks; add --full for actual weights and620-draw replay."""
from __future__ import annotations
import argparse
import csv
import json
from pathlib import Path
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "src"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--full", action="store_true")
    args = parser.parse_args()
    suite = unittest.defaultTestLoader.discover(str(ROOT / "tests"))
    result = unittest.TextTestRunner(stream=sys.stderr, verbosity=1).run(suite)
    if not result.wasSuccessful():
        return 1
    checks = {"unit_and_contract_tests": result.testsRun, "failures": 0, "full": args.full}
    if args.full:
        import numpy as np
        from payday_engine import Engine
        from payday_engine.backtest import replay_backtest
        engine = Engine(ROOT / "assets")
        req = json.loads((ROOT / "examples/consensus20_snapshot.json").read_text())
        actual = engine.predict(req)
        frozen = engine.predict({**req, "mode": "replay"})
        assert actual["selected_numbers"] == frozen["selected_numbers"]
        for model in ["ensemble", "ridge"]:
            a = engine.predict({**req, "method": model})
            b = engine.predict({**req, "method": model, "mode": "replay"})
            assert np.allclose(a["model_marginals"], b["model_marginals"], atol=1e-12, rtol=0)
        checks["snapshot_equals_frozen_forecast"] = True
        with tempfile.TemporaryDirectory() as temp:
            directory = Path(temp) / "backtest20"
            summary = replay_backtest(ROOT / "assets", ticket_size=20, output_directory=directory)
            with (directory / "backtest.csv").open() as handle:
                actual_rows = list(csv.DictReader(handle))
            with (ROOT / "assets/backtest/reference_backtest_20.csv").open(encoding="utf-8-sig") as handle:
                reference_rows = list(csv.DictReader(handle))
            reference = {(r["model"], int(r["draw_id"])): r for r in reference_rows}
            for row in actual_rows:
                key = ("ensemble_v04" if row["method"] == "ensemble" else row["method"], int(row["contest"]))
                prior = reference[key]
                assert row["selected_numbers"] == prior["selected_twenty"]
                assert int(row["hits"]) == int(prior["hits"])
            checks["historical_tickets_reproduced"] = len(actual_rows)
            checks["historical_contests"] = summary["n_contests"]
            checks["six_hit_draws"] = {name: value["six_hit_draws"] for name, value in summary["metrics"].items()}
    print(json.dumps({"status": "passed", "checks": checks}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
