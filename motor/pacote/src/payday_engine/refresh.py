"""Refit the established ensemble on an append-only complete draw history.

No model selection, backtest, download, schedule lookup or bet submission is
performed here. The supplied template fixes every model hyperparameter and the
neural calibration. Its observed history must be an exact prefix of the new
history. The output is a separate snapshot; no template file is changed.
"""
from __future__ import annotations

from copy import deepcopy
from datetime import date, datetime, timezone
import hashlib
import importlib.metadata
import json
import os
from pathlib import Path
import re
import shutil
import tempfile
import time

import numpy as np


EXPECTED_EXPERT_NAMES = [
    "uniform", "bayes_frequency", "reservoir", "nhits_adapted", "markov_switching"
]
REFRESH_PROTOCOL = "append-only-frozen-hyperparameter-refit-v1"


def _json_read(path):
    result = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(result, dict):
        raise ValueError(f"Expected a JSON object: {Path(path).name}")
    return result


def _json_write(path, value):
    Path(path).write_text(json.dumps(value, indent=2, ensure_ascii=False,
                                    allow_nan=False) + "\n", encoding="utf-8")


def _history(targets, dates):
    try:
        original = np.asarray(targets)
        if original.dtype.kind not in "biuf":
            raise ValueError("History outcomes must be numeric binary values")
        values = np.array(original, dtype=np.float64, copy=True)
    except (TypeError, OverflowError) as exc:
        raise ValueError("History outcomes must be a numeric n-by-60 array") from exc
    if (values.ndim != 2 or values.shape[1] != 60 or len(values) < 1
            or not np.isfinite(values).all()
            or not np.isin(values, [0, 1]).all()
            or not np.all(values.sum(axis=1) == 6)):
        raise ValueError("History must contain complete binary 6/60 rows from contest 1")
    if isinstance(dates, (str, bytes)):
        raise TypeError("dates must contain one canonical ISO date per contest")
    days = list(dates)
    if len(days) != len(values):
        raise ValueError("Expected one date per history outcome")
    parsed = []
    for value in days:
        if not isinstance(value, (str, np.str_)):
            raise TypeError("Supply civil dates as canonical YYYY-MM-DD strings")
        day = date.fromisoformat(str(value))
        if day.isoformat() != value:
            raise ValueError("Use canonical YYYY-MM-DD dates")
        parsed.append(day)
    if any(right < left for left, right in zip(parsed, parsed[1:])):
        raise ValueError("Dates must be chronological in contest order")
    return values, [day.isoformat() for day in parsed], parsed


def _prepare(targets, dates, template_snapshot, history_sha256):
    values, day_strings, days = _history(targets, dates)
    root = Path(template_snapshot)
    card = _json_read(root / "model_card.json")
    if card.get("model_names") != EXPECTED_EXPERT_NAMES:
        raise ValueError("Template has unsupported ensemble experts or expert order")
    if card.get("draw_size", 6) != 6:
        raise ValueError("Template does not describe six-number draws")
    configs = card.get("model_configs")
    if not isinstance(configs, dict) or any(
            not isinstance(configs.get(name), dict)
            for name in ["bayes_frequency", "markov_switching", "reservoir",
                         "nhits_adapted", "adaptive_ensemble"]):
        raise ValueError("Template lacks frozen model configurations")
    neural = configs["nhits_adapted"]
    if not isinstance(neural.get("config"), dict):
        raise ValueError("Template lacks the frozen neural configuration")
    shrink = neural.get("shrink")
    if isinstance(shrink, bool) or not isinstance(shrink, (int, float)) or not np.isfinite(shrink) or shrink < 0:
        raise ValueError("Template has an invalid neural calibration")
    calibration = _json_read(root / "nhits_calibration.json")
    if (calibration.get("logit_shrink") != shrink
            or calibration.get("checkpoint_contains_raw_logits") is not True
            or calibration.get("selected_on_validation_only") is not True):
        raise ValueError("Template calibration and model card disagree")
    minimum = max(200, int(neural["config"]["lookback"]) + int(neural["config"]["horizon"]),
                  int(configs["reservoir"]["burn_in"]) + 1)
    if len(values) < minimum:
        raise ValueError(f"At least {minimum} complete draws are required")
    with np.load(root / "observed_history.npz", allow_pickle=False) as stored:
        previous_values, previous_dates, _ = _history(stored["targets"], stored["dates"])
        previous_contests = np.array(stored["contests"], copy=True)
        previous_exog = np.array(stored["exogenous"], dtype=np.float64, copy=True)
    n_previous = len(previous_values)
    if (previous_contests.shape != (n_previous,)
            or not np.issubdtype(previous_contests.dtype, np.integer)
            or not np.array_equal(previous_contests, np.arange(1, n_previous + 1))):
        raise ValueError("Template history must contain every contest from 1")
    if previous_exog.shape != (n_previous, 10) or not np.isfinite(previous_exog).all():
        raise ValueError("Template exogenous history must have ten finite features")
    if (isinstance(card.get("fit_through_contest"), bool)
            or not isinstance(card.get("fit_through_contest"), int)
            or card["fit_through_contest"] != n_previous
            or card.get("fit_through_date") != previous_dates[-1]):
        raise ValueError("Template model card and stored history cutoffs disagree")
    if len(values) < n_previous:
        raise ValueError("Refresh cannot remove observations from the template history")
    if (not np.array_equal(values[:n_previous], previous_values)
            or day_strings[:n_previous] != previous_dates):
        raise ValueError("Refresh history must preserve the exact template outcomes and dates")
    if history_sha256 is not None and (
            not isinstance(history_sha256, str)
            or re.fullmatch(r"[a-fA-F0-9]{64}", history_sha256) is None):
        raise ValueError("history_sha256 must be a 64-character hexadecimal SHA-256")
    return values, day_strings, days, deepcopy(card), deepcopy(calibration), previous_exog


def refit_snapshot(targets, dates, *, template_snapshot, output_directory,
                   history_sha256: str | None = None):
    """Build and verify a new ensemble snapshot using frozen hyperparameters.

    ``targets`` has shape (n,60), exactly six ones per row, and represents all
    contests 1..n. ``dates`` supplies their canonical civil dates. The template's
    outcomes and dates must be an exact prefix. Passing the same history is
    allowed as an explicit reproduction run. It does not reproduce earlier
    out-of-sample evaluation: those models had different training cutoffs.

    ``history_sha256`` optionally identifies the caller's source file; an
    additional canonical content hash is calculated independently. The caller
    is responsible for verifying that newly appended outcomes are official.

    Dependencies for training are imported lazily. Neural training runs on CPU
    with its established deterministic settings (the original trainer sets one
    Torch thread). Other local work is limited to two BLAS threads. The prior
    Torch thread count is restored before returning. Cross-version and
    cross-platform bitwise equivalence is not asserted.

    Output publication uses an exclusive sibling lock and a temporary sibling
    directory, followed by rename after verification. Callers must respect the
    lock and must not independently write the destination during training.
    """
    output = Path(output_directory).expanduser().absolute()
    template = Path(template_snapshot).expanduser().absolute()
    if os.path.lexists(output):
        raise FileExistsError("Use a new output directory; existing snapshots are preserved")
    y, date_strings, days, card, calibration, template_exog = _prepare(
        targets, dates, template, history_sha256)
    # Validation above runs without Torch/ephem and creates no output artifacts.
    import torch
    from threadpoolctl import threadpool_limits
    from payday.lottery.environment import lunar_features
    from payday.lottery.evaluation import AdaptiveEnsemble
    from payday.lottery.inference import TrainedLotteryEnsemble, REQUIRED_FILES
    from payday.lottery.neural_set import train_neural
    from payday.lottery.regime_models import BayesianFrequencyModel, MarkovSwitchingSetModel
    from payday.lottery.reservoir_set import ReservoirSetModel
    from payday.lottery.training_features import exogenous_row, feature_manifest

    # Verify the template weights, configurations and sufficient statistics too.
    TrainedLotteryEnsemble.load(template)
    output.parent.mkdir(parents=True, exist_ok=True)
    lock_path = output.parent / ("." + output.name + ".refresh.lock")
    lock_descriptor = os.open(lock_path, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    temporary = None
    previous_threads = torch.get_num_threads()
    started = time.monotonic()
    try:
        with os.fdopen(lock_descriptor, "w", encoding="utf-8") as lock:
            lock.write(json.dumps({"pid": os.getpid(), "output": str(output)}) + "\n")
        if os.path.lexists(output):
            raise FileExistsError("Output appeared during validation; no files were replaced")
        temporary = Path(tempfile.mkdtemp(prefix="." + output.name + ".building-", dir=output.parent))
        torch.set_num_threads(2)
        with threadpool_limits(limits=2):
            rows = []
            previous_day = None
            for day in days:
                lunar = lunar_features(day)
                rows.append(exogenous_row(day, lunar["phase_fraction"], lunar["illumination_fraction"],
                                          lunar["lunar_distance_km"], lunar["lunar_age_days"],
                                          previous_date=previous_day))
                previous_day = day
            exogenous = np.asarray(rows, dtype=np.float64)
            if exogenous.shape != (len(y), 10) or not np.isfinite(exogenous).all():
                raise ValueError("Recomputed exogenous features are not finite n-by-10 values")
            # Very small workbook serialization differences are recorded, not
            # hidden. Material feature changes require explicit investigation.
            feature_difference = float(np.max(np.abs(exogenous[:len(template_exog)] - template_exog)))
            if feature_difference > 1e-9:
                raise ValueError("Recomputed historical calendar/lunar features differ from the template (>1e-9)")
            configs = card["model_configs"]
            for name, model_class in [("bayes_frequency", BayesianFrequencyModel),
                                      ("markov_switching", MarkovSwitchingSetModel)]:
                fitted = model_class(**configs[name]).fit(y)
                _json_write(temporary / (name + ".json"), fitted.export_state())
            reservoir = ReservoirSetModel(**configs["reservoir"]).fit(y, exogenous, len(y))
            reservoir.save(temporary / "reservoir.npz")
            neural_config = configs["nhits_adapted"]["config"]
            neural = train_neural(y, exogenous, len(y), neural_config,
                                  validation_end=None, output_dir=None)
            neural.save(temporary / "nhits_adapted.pt")
            _json_write(temporary / "neural_training.json", {
                "training_samples": int(neural.training_samples),
                "training_target_max_index": int(neural.training_target_max_index),
                "train_end_exclusive": int(neural.train_end),
                "validation_end_exclusive": None,
                "selected_epoch": int(neural.selected_epoch),
                "epoch_selection": "frozen from template; no new epoch selection",
                "train_history": neural.train_history,
            })
            _json_write(temporary / "nhits_calibration.json", calibration)
            np.savez_compressed(temporary / "observed_history.npz", targets=y,
                                exogenous=exogenous, contests=np.arange(1, len(y) + 1, dtype=np.int64),
                                dates=np.asarray(date_strings))
            ensemble = AdaptiveEnsemble(EXPECTED_EXPERT_NAMES, **configs["adaptive_ensemble"])
            _json_write(temporary / "ensemble_initial_state.json", ensemble.state_dict())

            canonical = hashlib.sha256()
            canonical.update(b"payday-history-v1\n")
            canonical.update(np.ascontiguousarray(y, dtype=np.uint8).tobytes())
            canonical.update(("\n".join(date_strings) + "\n").encode("utf-8"))
            parent_cutoff = card["fit_through_contest"]
            card.update({
                "fit_through_contest": len(y), "fit_through_date": date_strings[-1],
                "features": feature_manifest(),
                "performance_status": "Refit uses all supplied outcomes with frozen hyperparameters. No new out-of-sample performance measurement was performed.",
                "evaluation_status": "not_evaluated_after_refit",
                "ensemble_state": "reset to validation-selected prior after expert refit",
                "missing_newer_outcomes": "Only supplied complete outcomes through the declared cutoff are included.",
                "refresh_protocol": REFRESH_PROTOCOL,
                "parent_fit_through_contest": parent_cutoff,
                "parent_model_card_sha256": hashlib.sha256((template / "model_card.json").read_bytes()).hexdigest(),
                "history_source_sha256": history_sha256.lower() if history_sha256 else None,
                "history_canonical_sha256": canonical.hexdigest(),
                "new_observations": len(y) - parent_cutoff,
                "same_history_refit": len(y) == parent_cutoff,
                "template_exogenous_max_absolute_difference": feature_difference,
                "hyperparameters_reselected": False,
                "neural_calibration_reselected": False,
                "created_at_utc": datetime.now(timezone.utc).isoformat(),
                "runtime_versions": {name: importlib.metadata.version(name) for name in
                                     ["numpy", "scipy", "torch", "ephem", "threadpoolctl"]},
            })
            _json_write(temporary / "model_card.json", card)
            torch.set_num_threads(2)
            verified = TrainedLotteryEnsemble.load(temporary)
            if verified.fit_through_contest != len(y) or verified.fit_through_date != date_strings[-1]:
                raise RuntimeError("Refitted snapshot did not verify at its declared cutoff")
            file_hashes = {name: hashlib.sha256((temporary / name).read_bytes()).hexdigest()
                           for name in [*REQUIRED_FILES, "nhits_calibration.json", "neural_training.json"]}
            result = {
                "status": "complete", "refresh_protocol": REFRESH_PROTOCOL,
                "output_directory": str(output), "fit_through_contest": len(y),
                "fit_through_date": date_strings[-1], "ready_for_contest": len(y) + 1,
                "announced_next_draw_date_required": True,
                "new_observations": len(y) - parent_cutoff,
                "same_history_refit": len(y) == parent_cutoff,
                "hyperparameters_reselected": False, "calibration_reselected": False,
                "ensemble_observations_after_refit": 0,
                "future_performance_measured": False,
                "history_source_sha256": card["history_source_sha256"],
                "history_canonical_sha256": canonical.hexdigest(),
                "template_exogenous_max_absolute_difference": feature_difference,
                "artifact_sha256": file_hashes,
                "duration_seconds": time.monotonic() - started,
            }
            _json_write(temporary / "refresh_run.json", result)
        if os.path.lexists(output):
            raise FileExistsError("Output appeared during training; no existing files were replaced")
        temporary.rename(output)
        temporary = None
        return result
    finally:
        torch.set_num_threads(previous_threads)
        if temporary is not None:
            shutil.rmtree(temporary, ignore_errors=True)
        lock_path.unlink(missing_ok=True)
