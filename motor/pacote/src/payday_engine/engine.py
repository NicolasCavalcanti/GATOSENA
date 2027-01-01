"""Public inference facade. Filesystem paths are server configuration, not request fields."""
from __future__ import annotations

from copy import deepcopy
import json
import operator
from pathlib import Path

import numpy as np

from . import __version__
from .history import load_history, civil_date, assert_snapshot_history
from .policy import choose_from_distributions
from .ridge import predict_ridge
from .rules import exact_reference

METHODS = {"uniform", "ridge", "ensemble", "consensus"}


def _integer(value, name, minimum=1, maximum=None):
    if isinstance(value, (bool, np.bool_)):
        raise TypeError(f"{name} must be an integer, not a boolean")
    try:
        result = int(operator.index(value))
    except TypeError as exc:
        raise TypeError(f"{name} must be an integer") from exc
    if result < minimum or (maximum is not None and result > maximum):
        raise ValueError(f"{name} outside supported range")
    return result


def validate_request(request: dict) -> dict:
    if not isinstance(request, dict):
        raise TypeError("Request must be a JSON object")
    allowed = {"contest", "draw_date", "method", "mode", "ticket_size", "candidate_size",
               "price_per_simple_cents", "price_as_of"}
    extra = set(request) - allowed
    if extra:
        raise ValueError(f"Unknown request fields: {sorted(extra)}")
    required = {"contest", "draw_date", "ticket_size"}
    if not required <= request.keys():
        raise ValueError(f"Missing fields: {sorted(required - request.keys())}")
    method, mode = request.get("method", "consensus"), request.get("mode", "snapshot")
    if method not in METHODS or mode not in {"snapshot", "replay"}:
        raise ValueError("Invalid method or mode")
    size = _integer(request["ticket_size"], "ticket_size", 6, 20)
    candidate = _integer(request.get("candidate_size", size), "candidate_size", 6, 20)
    if method != "consensus" and candidate != size:
        raise ValueError("candidate_size can differ from ticket_size only for consensus")
    if candidate < size:
        raise ValueError("candidate_size must be at least ticket_size")
    if ("price_per_simple_cents" in request) != ("price_as_of" in request):
        raise ValueError("Supply both price_per_simple_cents and price_as_of, or neither")
    price = request.get("price_per_simple_cents")
    if price is not None:
        price = _integer(price, "price_per_simple_cents", 1)
        civil_date(request["price_as_of"])
    elif "price_as_of" in request:
        raise ValueError("Price fields cannot be null")
    return {"contest": _integer(request["contest"], "contest"),
            "draw_date": civil_date(request["draw_date"]), "method": method, "mode": mode,
            "ticket_size": size, "candidate_size": candidate,
            "price_per_simple_cents": price, "price_as_of": request.get("price_as_of")}


class Engine:
    """Use one Engine per worker; snapshots and histories are immutable inputs.

    snapshot mode evaluates actual weights and fits Ridge on its locked cadence.
    replay mode uses a saved distribution for the exact saved date and contest.
    Neither mode downloads results or submits bets. Model caches are local to
    this instance. Parallel workers should own separate instances.
    """

    def __init__(self, assets_dir="assets", *, history_path=None, snapshot_dir=None):
        self.assets_dir = Path(assets_dir).resolve()
        self.bundle = json.loads((self.assets_dir / "bundle.json").read_text(encoding="utf-8"))
        self.history_path = Path(history_path).resolve() if history_path else self._asset(self.bundle["history"])
        self.snapshot_dir = Path(snapshot_dir).resolve() if snapshot_dir else self._asset(self.bundle["ensemble_snapshot"])
        self.history = load_history(self.history_path)
        self._ensemble = None
        self._ridge = None
        self._snapshot_history_checked = False
        self._prediction_cache = {}

    def _asset(self, relative):
        path = (self.assets_dir / relative).resolve()
        if not path.is_relative_to(self.assets_dir):
            raise ValueError("Bundle assets must stay inside assets_dir")
        return path

    def _frozen_distributions(self, request):
        e = json.loads(self._asset(self.bundle["frozen_ensemble"]).read_text(encoding="utf-8"))
        r = json.loads(self._asset(self.bundle["frozen_ridge"]).read_text(encoding="utf-8"))
        if request["contest"] != e["contest_number"] or request["draw_date"] != e["draw_date_used"]:
            raise ValueError("Replay is restricted to the exact contest and date of the saved forecast")
        if (r["target_draw"] != request["contest"] or r["target_date_published_by_api"] != request["draw_date"]
                or r["last_observed_draw"] != self.history.last_contest
                or e["model_prediction"]["metadata"]["fit_through_contest"] != self.history.last_contest):
            raise ValueError("Frozen ensemble, Ridge and active history have different cutoffs")
        # Require the complete saved history, even when the caller replaced CSV.
        assert_snapshot_history(self._asset(self.bundle["ensemble_snapshot"]), self.history)
        rp = np.empty(60)
        ranks = r["ranking_all_numbers"]
        if sorted(item["number"] for item in ranks) != list(range(1, 61)):
            raise ValueError("Incomplete Ridge frozen distribution")
        for item in ranks:
            rp[item["number"] - 1] = item["model_marginal_probability"]
        return e["joint_distribution"], rp, {
            "ensemble": e["model_prediction"]["metadata"],
            "ridge": {"parameter_training_last_contest": r["parameter_training_last_draw"],
                      "last_observed_contest": r["last_observed_draw"]},
            "forecast_recomputed_from_weights": False,
            "schedule_verified_live": False,
        }

    def _actual_distributions(self, request):
        joint, rp, meta = None, None, {"forecast_recomputed_from_weights": request["method"] != "uniform", "schedule_verified_live": False}
        method = request["method"]
        if method in {"ridge", "consensus"}:
            if self._ridge is None:
                self._ridge = predict_ridge(self.history.targets, contest_number=request["contest"], ticket_size=20)
            rp = np.asarray(self._ridge["marginal_probabilities"])
            meta["ridge"] = self._ridge["metadata"]
        if method in {"ensemble", "consensus"}:
            if not self._snapshot_history_checked:
                assert_snapshot_history(self.snapshot_dir, self.history)
                self._snapshot_history_checked = True
            if self._ensemble is None:
                try:
                    import torch
                    from payday.lottery.inference import TrainedLotteryEnsemble
                except ImportError as exc:
                    raise RuntimeError("Snapshot ensemble needs the full dependencies; install requirements-full.txt and the CPU torch lock") from exc
                torch.set_num_threads(2)
                self._ensemble = TrainedLotteryEnsemble.load(self.snapshot_dir)
            cache_key = (request["contest"], request["draw_date"])
            if cache_key not in self._prediction_cache:
                self._prediction_cache[cache_key] = self._ensemble.predict_distribution(
                    draw_date=request["draw_date"], contest_number=request["contest"])
            prediction = self._prediction_cache[cache_key]
            joint = prediction["forecast"]
            meta["ensemble"] = prediction["metadata"]
        return joint, rp, meta

    def predict(self, request: dict) -> dict:
        req = validate_request(request)
        if req["contest"] != self.history.last_contest + 1:
            raise ValueError(f"Only next contest {self.history.last_contest + 1} is supported by this history")
        if req["draw_date"] <= self.history.last_date:
            raise ValueError("draw_date must be after the last observed result date")
        if req["mode"] == "replay":
            joint, rp, metadata = self._frozen_distributions(req)
        else:
            joint, rp, metadata = self._actual_distributions(req)
        selected = choose_from_distributions(
            req["method"], contest=req["contest"], ticket_size=req["ticket_size"], candidate_size=req["candidate_size"],
            weights=None if joint is None else joint["weights"],
            logits=None if joint is None else joint["component_logits"], ridge_marginals=rp)
        reference = exact_reference(req["ticket_size"], price_per_simple_cents=req["price_per_simple_cents"],
                                    price_as_of=req["price_as_of"])
        result = {
            "schema_version": "1.0.0", "engine_version": __version__, "request": req,
            "selected_numbers": selected["selected_numbers"],
            "selected_numbers_formatted": " ".join(f"{n:02d}" for n in selected["selected_numbers"]),
            "theoretical_reference": reference,
            "model_joint_probability": selected["model_joint_probability"],
            "model_marginals": selected["model_marginals"],
            "decision": selected["decision"], "candidate_decisions": selected["candidate_decisions"],
            "component_marginals": selected.get("component_marginals"),
            "metadata": {**metadata, "history_first_contest": 1,
                         "history_last_contest": self.history.last_contest, "history_last_date": self.history.last_date,
                         "history_csv_sha256": self.history.source_sha256,
                         "evaluation_status": "exploratory_reused_history",
                         "real_world_predictive_advantage_established": False,
                         "number_order": "indices 0..59 are numbers 1..60",
                         "probability_interpretation": "Uniform reference is exact under a fair draw; ensemble probability is model-implied; Ridge and consensus have no joint probability.",
                         "schedule_source": "Caller-supplied civil date; no live schedule query",
                         "bet_submission_performed": False},
        }
        # Fail instead of emitting NaN/Infinity or numpy-only objects into an API.
        json.dumps(result, ensure_ascii=False, allow_nan=False)
        return deepcopy(result)
