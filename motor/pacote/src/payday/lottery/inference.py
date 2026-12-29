"""Load a trained snapshot and issue a conditional next-contest distribution.

This wrapper does not download results, verify a future schedule, complete
missing outcomes, or select a six-number ticket.  The supplied v0.3 snapshot
ends at contest 3099; a later snapshot can be loaded after its complete history
has been updated and its models refitted.  Only the immediate next contest is
accepted, with a caller-supplied civil date after the last recorded draw.

The N-HiTS checkpoint contains raw logits.  Its validation-selected shrink
factor is read from the model card and applied exactly once.  Reservoir logits
already include their saved shrink factor.  Expert weights and within-HMM
state weights are multiplied to construct the full normalized set mixture.
"""
from __future__ import annotations

from copy import deepcopy
from dataclasses import asdict, is_dataclass
from datetime import date, datetime
import hashlib
import json
import math
import operator
from pathlib import Path

import numpy as np

from .environment import lunar_features
from .evaluation import AdaptiveEnsemble
from .regime_models import BayesianFrequencyModel, MarkovSwitchingSetModel, SetMixturePrediction
from .reservoir_set import ReservoirSetModel
from .training_features import EXOG_NAMES, exogenous_row

EXPERT_NAMES = ["uniform", "bayes_frequency", "reservoir", "nhits_adapted", "markov_switching"]
REQUIRED_FILES = ["model_card.json", "observed_history.npz", "bayes_frequency.json",
                  "markov_switching.json", "reservoir.npz", "nhits_adapted.pt",
                  "ensemble_initial_state.json"]


def _read_json(path):
    value = json.loads(Path(path).read_text(encoding="utf-8"))
    if not isinstance(value, dict):
        raise ValueError(f"Expected a JSON object in {Path(path).name}")
    return value


def load_neural_checkpoint(path):
    """Keep the data-only package importable without the optional torch extra."""
    from .neural_set import NeuralSetForecaster
    return NeuralSetForecaster.load(path)


def _civil_date(value):
    if isinstance(value, datetime):
        raise TypeError("Supply a civil date, not a datetime")
    if isinstance(value, date):
        return value
    if not isinstance(value, str):
        raise TypeError("draw_date must be YYYY-MM-DD or datetime.date")
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Use the canonical YYYY-MM-DD date format")
    return parsed


def _contest_number(value):
    if isinstance(value, (bool, np.bool_)):
        raise TypeError("contest_number must be an integer")
    try:
        value = operator.index(value)
    except TypeError as exc:
        raise TypeError("contest_number must be an integer") from exc
    if value < 1:
        raise ValueError("contest_number must be positive")
    return int(value)


def _check_config(actual, expected, label):
    actual = asdict(actual) if is_dataclass(actual) else (actual if isinstance(actual, dict) else vars(actual))
    for key, value in expected.items():
        if key not in actual or actual[key] != value:
            raise ValueError(f"{label} checkpoint differs from the model card at {key}")


class TrainedLotteryEnsemble:
    """A fixed refit snapshot; repeated forecasts do not update its history."""

    @classmethod
    def load(cls, directory):
        root = Path(directory)
        missing = [name for name in REQUIRED_FILES if not (root / name).is_file()]
        if missing:
            raise FileNotFoundError(f"Incomplete trained snapshot: {missing}")
        card = _read_json(root / "model_card.json")
        configs = card["model_configs"]
        if card["model_names"] != EXPERT_NAMES:
            raise ValueError("Unsupported expert names or expert order")
        with np.load(root / "observed_history.npz", allow_pickle=False) as history:
            targets = np.array(history["targets"], dtype=float, copy=True)
            exogenous = np.array(history["exogenous"], dtype=float, copy=True)
            contests = np.array(history["contests"], copy=True)
            raw_dates = np.array(history["dates"], copy=True)
        n = len(targets)
        if (targets.shape != (n, 60) or n < 1 or not np.isfinite(targets).all()
                or not np.isin(targets, [0, 1]).all() or not np.all(targets.sum(axis=1) == 6)):
            raise ValueError("Stored history must contain complete binary 6/60 outcomes")
        if exogenous.shape != (n, len(EXOG_NAMES)) or not np.isfinite(exogenous).all():
            raise ValueError("Stored exogenous history must have ten finite features")
        if (contests.shape != (n,) or not np.issubdtype(contests.dtype, np.integer)
                or not np.array_equal(contests, np.arange(1, n + 1))):
            raise ValueError("Stored contests must be the contiguous history beginning at 1")
        if raw_dates.shape != (n,):
            raise ValueError("Expected one date per stored contest")
        dates = [_civil_date(str(value)) for value in raw_dates]
        if any(b < a for a, b in zip(dates, dates[1:])):
            raise ValueError("Stored dates are not chronological")
        if (_contest_number(card["fit_through_contest"]) != int(contests[-1])
                or _civil_date(card["fit_through_date"]) != dates[-1]):
            raise ValueError("Model card and stored history have different cutoffs")

        bayes_state = _read_json(root / "bayes_frequency.json")
        markov_state = _read_json(root / "markov_switching.json")
        _check_config(bayes_state["parameters"], configs["bayes_frequency"], "Bayesian")
        _check_config(markov_state["parameters"], configs["markov_switching"], "Markov")
        bayes = BayesianFrequencyModel.from_state(bayes_state)
        markov = MarkovSwitchingSetModel.from_state(markov_state)
        reservoir = ReservoirSetModel.load(root / "reservoir.npz")
        neural = load_neural_checkpoint(root / "nhits_adapted.pt")
        _check_config(reservoir.config, configs["reservoir"], "Reservoir")
        _check_config(neural.config, configs["nhits_adapted"]["config"], "Neural")
        for name, model in [("Bayesian", bayes), ("Markov", markov)]:
            if model.n_observed_ != n or model.fit_samples_ != n:
                raise ValueError(f"{name} model does not match the complete refit history")
        if not np.array_equal(bayes.counts_, targets.sum(axis=0)):
            raise ValueError("Bayesian sufficient statistics disagree with stored outcomes")
        if reservoir.fit_end != n or neural.train_end != n or neural.validation_end is not None:
            raise ValueError("Saved network/readout does not represent the declared full-history refit")
        if n < int(neural.config.lookback):
            raise ValueError("Stored history is shorter than the neural lookback")

        shrink = float(configs["nhits_adapted"]["shrink"])
        if not math.isfinite(shrink) or shrink < 0:
            raise ValueError("Neural logit shrink must be finite and nonnegative")
        calibration_file = root / "nhits_calibration.json"
        if calibration_file.exists():
            calibration = _read_json(calibration_file)
            if (float(calibration["logit_shrink"]) != shrink
                    or calibration.get("checkpoint_contains_raw_logits") is not True
                    or calibration.get("selected_on_validation_only") is not True):
                raise ValueError("Neural calibration sidecar conflicts with the model card")
        ensemble = AdaptiveEnsemble.from_state_dict(_read_json(root / "ensemble_initial_state.json"))
        if ensemble.names != EXPERT_NAMES or ensemble.observations != 0:
            raise ValueError("Refitted experts require the declared initial ensemble state")
        _check_config(ensemble.state_dict(), configs["adaptive_ensemble"], "Ensemble")

        result = cls()
        result._card = deepcopy(card)
        result._targets, result._exogenous, result._contests = targets, exogenous, contests
        result._dates = tuple(dates)
        result._bayes, result._markov = bayes, markov
        result._reservoir, result._neural, result._ensemble = reservoir, neural, ensemble
        result._neural_shrink = shrink
        result._artifact_sha256 = {name: hashlib.sha256((root / name).read_bytes()).hexdigest() for name in REQUIRED_FILES}
        if calibration_file.exists():
            result._artifact_sha256[calibration_file.name] = hashlib.sha256(calibration_file.read_bytes()).hexdigest()
        for array in (result._targets, result._exogenous, result._contests):
            array.setflags(write=False)
        return result

    @property
    def fit_through_contest(self):
        return int(self._contests[-1])

    @property
    def fit_through_date(self):
        return self._dates[-1].isoformat()

    def predict_distribution(self, draw_date, contest_number):
        """Return JSON-safe full-set mixture, marginal probabilities and context.

        No result is observed, no model is refitted and no ticket is selected.
        The caller must provide the announced date of the immediate next draw.
        """
        number = _contest_number(contest_number)
        day = _civil_date(draw_date)
        if number != self.fit_through_contest + 1:
            raise ValueError("Only the immediate next contest is supported; refresh missing history first")
        if day <= self._dates[-1]:
            raise ValueError("The requested date must be after the stored last draw date")
        lunar = lunar_features(day)
        current_exog = exogenous_row(day, lunar["phase_fraction"], lunar["illumination_fraction"],
                                     lunar["lunar_distance_km"], lunar["lunar_age_days"],
                                     previous_date=self._dates[-1])
        n = len(self._targets)
        targets = np.vstack([self._targets, np.full((1, 60), np.nan)])
        exogenous = np.vstack([self._exogenous, current_exog])
        reservoir_logits = self._reservoir.predict_logits(targets, exogenous, np.array([n]))
        neural_logits = self._neural.predict_logits(targets, exogenous, np.array([n]))
        if np.shape(reservoir_logits) != (1, 60) or np.shape(neural_logits) != (1, 60):
            raise ValueError("Expert inference must return one 60-logit vector")
        predictions = {
            "uniform": SetMixturePrediction([1.0], np.zeros(60), 6),
            "bayes_frequency": self._bayes.predict_next(),
            "reservoir": SetMixturePrediction([1.0], reservoir_logits[0], 6),
            "nhits_adapted": SetMixturePrediction([1.0], neural_logits[0] * self._neural_shrink, 6),
            "markov_switching": self._markov.predict_next(),
        }
        expert_weights = self._ensemble.weights
        weights, logits, component_names = [], [], []
        for name, expert_weight in zip(EXPERT_NAMES, expert_weights):
            expert = predictions[name]
            if expert.n_numbers != 60 or expert.draw_size != 6:
                raise ValueError("Expert prediction has incompatible draw rules")
            for index, (state_weight, state_logits) in enumerate(zip(expert.weights, expert.component_logits)):
                weights.append(float(expert_weight * state_weight))
                logits.append(state_logits)
                component_names.append(name if len(expert.weights) == 1 else f"{name}:state_{index}")
        mixture = SetMixturePrediction(weights, np.asarray(logits), 6)
        return {
            "forecast": mixture.as_dict(),
            "marginal_probabilities": mixture.marginals.tolist(),
            "metadata": {
                "contest_number": number, "draw_date": day.isoformat(),
                "fit_through_contest": self.fit_through_contest,
                "fit_through_date": self.fit_through_date,
                "history_scope": f"Stored history ends at contest {self.fit_through_contest} ({self.fit_through_date}); no later outcomes are included or inferred.",
                "forecast_status": "Conditional one-step distribution from refitted models; future performance has not been measured.",
                "date_assumption": "Caller supplies the announced next draw date; this wrapper does not query or verify schedules.",
                "number_order": "Marginal array indices 0..59 correspond to numbers 1..60.",
                "lunar_reference_datetime_utc": lunar["reference_datetime_utc"],
                "lunar_method_version": lunar["method_version"],
                "lunar_time_basis": "12:00 America/Sao_Paulo, a deterministic convention, not the actual draw hour",
                "excluded_context": ["retrospective ERA5", "current venue", "current municipality", "undocumented physical variables"],
                "neural_logit_shrink": self._neural_shrink,
                "reservoir_shrink_handling": "Already applied by ReservoirSetModel.predict_logits; not applied again",
                "expert_weights": {name: float(weight) for name, weight in zip(EXPERT_NAMES, expert_weights)},
                "ensemble_observations_after_refit": int(self._ensemble.observations),
                "mixture_component_names": component_names,
                "artifact_sha256": self._artifact_sha256.copy(),
            },
        }
