"""CLI adapter. Successful output and handled errors are strict JSON."""
from __future__ import annotations

import argparse
from contextlib import redirect_stdout
import csv
import hashlib
import itertools
import json
from pathlib import Path
import sys


def _numbers(value):
    fields = value.replace(",", " ").split()
    if not fields or any(not field.isascii() or not field.isdigit() for field in fields):
        raise ValueError("Numbers must be decimal integers separated by spaces or commas")
    return [int(field) for field in fields]


def _emit(value, output=None):
    text = json.dumps(value, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    if output:
        path = Path(output)
        path.parent.mkdir(parents=True, exist_ok=True)
        # Existing user outputs are preserved unless explicitly removed by caller.
        with path.open("x", encoding="utf-8") as handle:
            handle.write(text)
    sys.stdout.write(text)


def main(argv=None):
    parser = argparse.ArgumentParser(description="PayDay calculation engine: model selection, exact odds and reproducible evaluation")
    sub = parser.add_subparsers(dest="command", required=True)
    predict = sub.add_parser("predict", help="Evaluate a snapshot or replay its saved next-draw distribution")
    predict.add_argument("--assets", default="assets")
    predict.add_argument("--request", required=True, help="JSON request path, or - for stdin")
    predict.add_argument("--history", help="Complete history CSV; defaults to bundle history")
    predict.add_argument("--snapshot", help="Matching ensemble snapshot directory")
    predict.add_argument("--output")
    theory = sub.add_parser("theory", help="Exact fair-draw probabilities and optional explicit-price estimate")
    theory.add_argument("--size", type=int, required=True)
    theory.add_argument("--unit-price-cents", type=int)
    theory.add_argument("--price-as-of")
    theory.add_argument("--output")
    simulation = sub.add_parser("simulate", help="Fair-draw Monte Carlo reference; does not forecast numbers")
    simulation.add_argument("--size", type=int, default=20)
    simulation.add_argument("--contests", type=int, default=620)
    simulation.add_argument("--replicates", type=int, default=100000)
    simulation.add_argument("--seed", type=int, default=20261229)
    simulation.add_argument("--output")
    backtest = sub.add_parser("backtest", help="Replay the bundled 620 chronological forecasts")
    backtest.add_argument("--assets", default="assets")
    backtest.add_argument("--size", type=int, default=20)
    backtest.add_argument("--candidate-size", type=int)
    backtest.add_argument("--output-dir", required=True)
    refresh = sub.add_parser("refit", help="Train a new snapshot on an append-only complete history with frozen hyperparameters")
    refresh.add_argument("--history", required=True)
    refresh.add_argument("--template", required=True)
    refresh.add_argument("--output-dir", required=True)
    score = sub.add_parser("score", help="Count hits and winning simple combinations")
    score.add_argument("--ticket", required=True)
    score.add_argument("--actual", required=True)
    expand = sub.add_parser("expand", help="Export every six-number combination covered by a selected ticket")
    expand.add_argument("--ticket", required=True)
    expand.add_argument("--csv", required=True)
    check = sub.add_parser("check-bundle", help="Verify the file hashes in the distributed package")
    check.add_argument("--root", default=".")
    args = parser.parse_args(argv)
    try:
        if args.command == "predict":
            from .engine import Engine
            raw = sys.stdin.read() if args.request == "-" else Path(args.request).read_text(encoding="utf-8")
            request = json.loads(raw, parse_constant=lambda value: (_ for _ in ()).throw(ValueError(f"Invalid JSON constant {value}")))
            value = Engine(args.assets, history_path=args.history, snapshot_dir=args.snapshot).predict(request)
        elif args.command == "theory":
            from .rules import exact_reference
            value = exact_reference(args.size, price_per_simple_cents=args.unit_price_cents, price_as_of=args.price_as_of)
        elif args.command == "simulate":
            from .rules import simulate_null
            value = simulate_null(args.size, contests=args.contests, replicates=args.replicates, seed=args.seed)
        elif args.command == "backtest":
            from .backtest import replay_backtest
            value = replay_backtest(args.assets, ticket_size=args.size, candidate_size=args.candidate_size,
                                    output_directory=args.output_dir)
        elif args.command == "refit":
            from .history import load_history
            from .refresh import refit_snapshot
            history = load_history(args.history)
            with redirect_stdout(sys.stderr):
                value = refit_snapshot(history.targets, history.dates, template_snapshot=args.template,
                                       output_directory=args.output_dir, history_sha256=history.source_sha256)
        elif args.command == "score":
            from .rules import score_ticket
            value = score_ticket(_numbers(args.ticket), _numbers(args.actual))
        elif args.command == "expand":
            from .rules import score_ticket, exact_reference
            numbers = _numbers(args.ticket)
            validated = score_ticket(numbers, [1, 2, 3, 4, 5, 6])
            numbers = validated["selected_numbers"]
            path = Path(args.csv)
            path.parent.mkdir(parents=True, exist_ok=True)
            with path.open("x", encoding="utf-8", newline="") as handle:
                writer = csv.writer(handle)
                writer.writerow([f"n{i}" for i in range(1, 7)])
                writer.writerows(itertools.combinations(numbers, 6))
            value = {"status": "complete", "csv": str(path), "selected_numbers": numbers,
                     "simple_combinations": exact_reference(len(numbers))["simple_combinations"],
                     "coverage": "complete expansion, not a reduced wheel", "bet_submission_performed": False}
        elif args.command == "check-bundle":
            root = Path(args.root).resolve()
            hashes = json.loads((root / "SHA256SUMS.json").read_text(encoding="utf-8"))
            failed = []
            for relative, digest in hashes.items():
                path = (root / relative).resolve()
                if (not path.is_relative_to(root) or not path.is_file()
                        or hashlib.sha256(path.read_bytes()).hexdigest() != digest):
                    failed.append(relative)
            if failed:
                raise ValueError(f"Bundle integrity check failed: {failed}")
            value = {"status": "complete", "checked_files": len(hashes), "failed_files": []}
        _emit(value, getattr(args, "output", None))
        return 0
    except (ValueError, TypeError, KeyError, OSError, RuntimeError, ImportError) as exc:
        sys.stdout.write(json.dumps({"error": {"type": type(exc).__name__, "message": str(exc)}},
                                   ensure_ascii=False, allow_nan=False) + "\n")
        return 2
