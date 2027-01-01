"""Causal mixtures and held-out scoring for the Mega-Sena 6/60 target.

Nothing here fits on a future outcome.  ``AdaptiveEnsemble.predict`` uses its
current weights; only a subsequent explicit ``observe`` changes those weights.
The probability supplied to predict is the score of the realized set under an
already issued component forecast.  It never affects that forecast's marginals.
"""
from __future__ import annotations

import math
import operator
from typing import Mapping

import numpy as np

N_ITEMS = 60
SET_SIZE = 6


def _integer(value, name, minimum=0):
    if isinstance(value, (bool, np.bool_)):
        raise TypeError(f"{name} must be an integer")
    try:
        value = operator.index(value)
    except TypeError as exc:
        raise TypeError(f"{name} must be an integer") from exc
    if value < minimum:
        raise ValueError(f"{name} must be >= {minimum}")
    return value


def _marginals(value, rows):
    array = np.asarray(value, dtype=np.float64)
    if array.shape != (rows, N_ITEMS) or not np.isfinite(array).all():
        raise ValueError(f"marginals must have finite shape ({rows},60)")
    if np.any(array < -1e-12) or np.any(array > 1 + 1e-12):
        raise ValueError("marginals must be probabilities in [0,1]")
    if not np.allclose(array.sum(axis=1), SET_SIZE, atol=1e-6, rtol=0):
        raise ValueError("each marginal vector must sum to 6")
    return np.clip(array, 0.0, 1.0)


class AdaptiveEnsemble:
    """Fixed-share exponential weighting of complete probability distributions.

    The first name identifies the uniform reference.  ``eta`` and all prior/
    share parameters must be selected before the held-out test.  State updates
    are prequential: score using predict, then call observe once that outcome
    has become known.  This is a mixture, not an average of component logits.
    """

    def __init__(self, names, eta, prior_uniform=0.5, share=0.001):
        self.names = list(names)
        if not self.names or len(set(self.names)) != len(self.names) or any(not isinstance(n, str) or not n for n in self.names):
            raise ValueError("names must be nonempty unique strings, with uniform first")
        self.eta = float(eta)
        self.prior_uniform = float(prior_uniform)
        self.share = float(share)
        if not math.isfinite(self.eta) or self.eta < 0:
            raise ValueError("eta must be finite and nonnegative")
        if not math.isfinite(self.prior_uniform) or not 0 < self.prior_uniform <= 1:
            raise ValueError("prior_uniform must lie in (0,1]")
        if not math.isfinite(self.share) or not 0 <= self.share <= 1:
            raise ValueError("share must lie in [0,1]")
        if len(self.names) == 1:
            self._prior = np.ones(1)
        else:
            self._prior = np.full(len(self.names), (1 - self.prior_uniform) / (len(self.names) - 1))
            self._prior[0] = self.prior_uniform
        with np.errstate(divide="ignore"):
            self._log_prior = np.log(self._prior)
        self._log_weights = self._log_prior.copy()
        self.observations = 0

    @property
    def weights(self):
        return np.exp(self._log_weights).copy()

    def _scores(self, value):
        scores = np.asarray(value, dtype=np.float64)
        if scores.shape != (len(self.names),):
            raise ValueError("one component log probability is required per name")
        if np.isnan(scores).any() or np.isposinf(scores).any() or np.any(scores > 1e-12):
            raise ValueError("component log probabilities must be <= 0 and not NaN")
        if not np.isfinite(scores[0]):
            raise ValueError("the uniform reference must assign a finite log probability")
        return scores

    def predict(self, component_log_probs, component_marginals):
        """Return (mixture log probability, marginals, copied current weights)."""
        scores = self._scores(component_log_probs)
        marginals = _marginals(component_marginals, len(self.names))
        weights = self.weights
        log_probability = float(np.logaddexp.reduce(self._log_weights + scores))
        mixture = weights @ marginals
        return log_probability, mixture, weights.copy()

    def observe(self, component_log_probs):
        """Update after observing an outcome; return a copy of the new weights."""
        scores = self._scores(component_log_probs)
        if self.eta == 0:
            posterior = self._log_weights.copy()
        else:
            # Removing a common score only improves numerical stability.
            with np.errstate(over="ignore", invalid="ignore"):
                posterior = self._log_weights + self.eta * (scores - np.max(scores))
            normalizer = np.logaddexp.reduce(posterior)
            if not np.isfinite(normalizer):
                raise ValueError("component scores or eta exceed stable weight arithmetic")
            posterior -= normalizer
        if self.share == 1:
            new_log_weights = self._log_prior.copy()
        elif self.share == 0:
            new_log_weights = posterior
        else:
            new_log_weights = np.logaddexp(
                math.log1p(-self.share) + posterior,
                math.log(self.share) + self._log_prior)
        new_log_weights -= np.logaddexp.reduce(new_log_weights)
        self._log_weights = new_log_weights
        self.observations += 1
        return self.weights

    def state_dict(self):
        """JSON-safe checkpoint, including log weights too small to exponentiate."""
        return {"type": "causal_fixed_share_hedge", "version": 1,
                "names": self.names.copy(), "eta": self.eta,
                "prior_uniform": self.prior_uniform, "share": self.share,
                "observations": self.observations,
                "prior": self._prior.tolist(), "weights": self.weights.tolist(),
                "log_weights": [None if np.isneginf(x) else float(x) for x in self._log_weights]}

    to_dict = state_dict

    @classmethod
    def from_state_dict(cls, state):
        if state.get("type") != "causal_fixed_share_hedge" or state.get("version") != 1:
            raise ValueError("unsupported ensemble checkpoint")
        result = cls(state["names"], state["eta"], state["prior_uniform"], state["share"])
        logs = np.array([-np.inf if x is None else x for x in state["log_weights"]], dtype=float)
        if logs.shape != (len(result.names),) or np.isnan(logs).any() or np.isposinf(logs).any():
            raise ValueError("invalid checkpoint log weights")
        normalization = np.logaddexp.reduce(logs)
        if not np.isfinite(normalization) or abs(normalization) > 1e-10:
            raise ValueError("checkpoint weights must be normalized")
        if not np.allclose(state["prior"], result._prior, atol=1e-14, rtol=0):
            raise ValueError("checkpoint prior conflicts with its configuration")
        if not np.allclose(state["weights"], np.exp(logs), atol=1e-14, rtol=0):
            raise ValueError("checkpoint weight representations disagree")
        result._log_weights = logs.copy()
        result.observations = _integer(state["observations"], "observations")
        return result


def summarize(Y, log_probs, marginals, contests, seed=20261228):
    """Score already-issued forecasts; tie breaking never examines the target.

    ``e_hits`` is the model's own expected overlap in its selected six numbers,
    not an observed performance estimate.  ``mean_hits`` reports realized
    overlap.  Brier is averaged over contests *and* all 60 binary indicators.
    Random tie priorities depend only on seed and contest identifier; appending
    future contests or changing outcomes leaves earlier selections unchanged.
    """
    target = np.asarray(Y, dtype=float)
    if target.ndim != 2 or target.shape[1] != N_ITEMS or target.shape[0] == 0:
        raise ValueError("Y must have nonempty shape (contests,60)")
    if not np.isfinite(target).all() or not np.all((target == 0) | (target == 1)) or not np.all(target.sum(axis=1) == SET_SIZE):
        raise ValueError("each target must be binary and contain exactly 6 numbers")
    n = len(target)
    probabilities = _marginals(marginals, n)
    logs = np.asarray(log_probs, dtype=float)
    if logs.shape != (n,) or not np.isfinite(logs).all() or np.any(logs > 1e-12):
        raise ValueError("one finite nonpositive log probability is required per contest")
    identifiers = [_integer(x, "contest", 1) for x in contests]
    if len(identifiers) != n or len(set(identifiers)) != n:
        raise ValueError("contests must provide one unique identifier per row")
    seed = _integer(seed, "seed")
    selected, hits, expected = [], [], []
    for i, contest in enumerate(identifiers):
        generator = np.random.default_rng(np.random.SeedSequence([seed, contest]))
        tie_priority = generator.permutation(N_ITEMS)
        chosen = np.lexsort((tie_priority, -probabilities[i]))[:SET_SIZE]
        selected.append(sorted((chosen + 1).tolist()))
        hits.append(int(target[i, chosen].sum()))
        expected.append(float(probabilities[i, chosen].sum()))
    histogram = np.bincount(hits, minlength=SET_SIZE + 1)
    return {"n_contests": n, "nll": float(-logs.mean()), "total_nll": float(-logs.sum()),
            "brier": float(np.mean((probabilities - target) ** 2)),
            "e_hits": float(np.mean(expected)), "mean_hits": float(np.mean(hits)),
            "expected_hits_uniform": SET_SIZE * SET_SIZE / N_ITEMS,
            "hits_histogram": {str(i): int(histogram[i]) for i in range(SET_SIZE + 1)},
            "hits_at_least_3": int(np.sum(np.asarray(hits) >= 3)),
            "hits_at_least_4": int(np.sum(np.asarray(hits) >= 4)),
            "hits_at_least_5": int(np.sum(np.asarray(hits) >= 5)),
            "hits_6": int(histogram[6]), "contests": identifiers,
            "top6_numbers": selected, "top6_hits": hits,
            "expected_hits_by_contest": expected, "tie_break_seed": seed,
            "tie_break_method": "per-contest seeded permutation, independent of outcomes"}


def paired_uncertainty(lossdiff, block_length=10, replicates=2000, seed=20261228):
    """Circular block bootstrap of paired per-contest NLL gains.

    Input sign is baseline NLL minus model NLL: positive means improvement.
    CI95 is a percentile interval for the paired mean, without multiplicity
    adjustment.  The approximate one-sided p-value uses the bootstrap centered
    at the null mean zero, with a +1 Monte Carlo correction.  Constant samples
    or a degenerate resampling distribution receive p=1 conservatively.
    """
    differences = np.asarray(lossdiff, dtype=float)
    if differences.ndim != 1 or len(differences) == 0 or not np.isfinite(differences).all():
        raise ValueError("lossdiff must be a nonempty finite vector")
    block_length = _integer(block_length, "block_length", 1)
    replicates = _integer(replicates, "replicates", 1)
    seed = _integer(seed, "seed")
    n = len(differences)
    length = min(block_length, n)
    mean = float(differences.mean())
    result = {"n": n, "mean_gain": mean, "ci95": [mean, mean], "p_one_sided": 1.0,
              "replicates": replicates, "block_length": length, "requested_block_length": block_length,
              "seed": seed, "method": "circular_block_percentile_ci_centered_one_sided_bootstrap",
              "gain_definition": "baseline_nll_minus_model_nll", "ci_multiplicity_adjusted": False}
    if n < 2 or np.ptp(differences) == 0:
        result["degenerate"] = True
        return result
    generator = np.random.default_rng(seed)
    starts = generator.integers(0, n, size=(replicates, math.ceil(n / length)))
    indices = ((starts[:, :, None] + np.arange(length)) % n).reshape(replicates, -1)[:, :n]
    means = differences[indices].mean(axis=1)
    result["ci95"] = np.quantile(means, [0.025, 0.975]).tolist()
    if np.ptp(means) == 0:
        result["degenerate"] = True
        return result
    centered_means = (differences - mean)[indices].mean(axis=1)
    result["p_one_sided"] = float((1 + np.count_nonzero(centered_means >= mean)) / (replicates + 1))
    result["degenerate"] = False
    return result


def holm_adjust(pvals: Mapping):
    """Holm step-down family-wise adjustment, preserving the original keys."""
    values = {key: float(value) for key, value in pvals.items()}
    if any(not math.isfinite(value) or not 0 <= value <= 1 for value in values.values()):
        raise ValueError("p-values must be finite and lie in [0,1]")
    ordered = sorted(values, key=values.get)
    adjusted, previous = {}, 0.0
    for index, key in enumerate(ordered):
        previous = min(1.0, max(previous, (len(ordered) - index) * values[key]))
        adjusted[key] = previous
    return {key: adjusted[key] for key in values}
