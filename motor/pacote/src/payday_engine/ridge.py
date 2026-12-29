"""The frozen PayDay ``ridge_var_lag3`` protocol, exposed for integration.

Rows in ``targets`` must correspond to all Mega-Sena draws 1..N, in order.
The caller must validate draw identifiers and dates when ingesting its source;
the ndarray alone cannot detect a missing contest replaced by another row.

This model produces inclusion marginals, not a joint six-number distribution.
The held-out-phase refit anchor (2479, zero based) deliberately stays fixed as
new results are appended. Changing the anchor, alpha or training cadence creates
a different protocol and must not silently overwrite this one.
"""
from __future__ import annotations

from numbers import Integral
from typing import Any

import numpy as np
from scipy.special import expit, logit
from sklearn.linear_model import Ridge
from threadpoolctl import threadpool_limits


PROTOCOL_ID = "ridge_var_lag3_v02_frozen"
UNIVERSE_SIZE = 60
DRAW_SIZE = 6
SEED = 20261228
WARMUP = 200
REFIT_EVERY = 50
REFIT_ANCHOR = 2479
ALPHA = 1000.0


def _integer(value: Any, name: str) -> int:
    if isinstance(value, (bool, np.bool_)) or not isinstance(value, Integral):
        raise ValueError(f"{name} must be an integer")
    return int(value)


def validate_targets(targets: np.ndarray) -> np.ndarray:
    """Return a float64 array after rejecting invalid or incomplete row shapes."""
    try:
        y = np.asarray(targets, dtype=np.float64)
    except (TypeError, ValueError) as exc:
        raise ValueError("targets must be a numeric (N, 60) binary array") from exc
    if y.ndim != 2 or y.shape[1] != UNIVERSE_SIZE:
        raise ValueError("targets must have shape (N, 60)")
    if len(y) < REFIT_ANCHOR:
        raise ValueError(
            f"This frozen protocol requires complete history 1..{REFIT_ANCHOR} "
            "or later; its first supported forecast is contest 2480"
        )
    if not np.isfinite(y).all() or not np.isin(y, [0.0, 1.0]).all():
        raise ValueError("targets must contain only finite binary values 0 and 1")
    if not np.all(y.sum(axis=1) == DRAW_SIZE):
        raise ValueError("Every target row must contain exactly six ones")
    return np.ascontiguousarray(y)


def coherent_probabilities(probabilities: np.ndarray) -> np.ndarray:
    """Apply the original common-logit shift so each row sums to six.

    This preserves rank; it does not estimate dependence or validate calibration.
    ``predict_ridge`` first clips raw regression output to [1e-6, 1-1e-6], as
    in the original implementation. The 1e-12 bound below is the original
    numerical guard in the shared coherence function.
    """
    p = np.asarray(probabilities, dtype=np.float64)
    if p.ndim == 0 or p.shape[-1] != UNIVERSE_SIZE or not np.isfinite(p).all():
        raise ValueError("Expected finite probabilities with final dimension 60")
    z = logit(np.clip(p, 1e-12, 1.0 - 1e-12))
    lo = -80.0 - z.max(axis=-1, keepdims=True)
    hi = 80.0 - z.min(axis=-1, keepdims=True)
    for _ in range(60):
        mid = (lo + hi) / 2.0
        mass = expit(z + mid).sum(axis=-1, keepdims=True)
        lo = np.where(mass < DRAW_SIZE, mid, lo)
        hi = np.where(mass >= DRAW_SIZE, mid, hi)
    return expit(z + (lo + hi) / 2.0)


def rank_marginals(
    probabilities: np.ndarray,
    *,
    contest_number: int,
    ticket_size: int = 20,
) -> dict[str, list[int]]:
    """Rank by descending marginal; break exact ties with the original seed.

    No tolerance-based tie is introduced. Number identifiers are one based.
    The same tie priority applies for every ticket size in a given contest.
    """
    contest = _integer(contest_number, "contest_number")
    size = _integer(ticket_size, "ticket_size")
    if contest < 1:
        raise ValueError("contest_number must be positive")
    if not DRAW_SIZE <= size <= 20:
        raise ValueError("ticket_size must be between 6 and 20")
    p = np.asarray(probabilities, dtype=np.float64)
    if p.shape != (UNIVERSE_SIZE,) or not np.isfinite(p).all():
        raise ValueError("probabilities must be a finite vector of length 60")
    if np.any((p < 0.0) | (p > 1.0)) or not np.isclose(
        p.sum(), DRAW_SIZE, rtol=0.0, atol=1e-8
    ):
        raise ValueError("Inclusion marginals must lie in [0, 1] and sum to 6")
    tie = np.random.default_rng(np.random.SeedSequence([SEED, contest])).random(60)
    ranked = np.lexsort((tie, -p)) + 1
    return {
        "selected_numbers": sorted(int(n) for n in ranked[:size]),
        "selected_numbers_ranked": [int(n) for n in ranked[:size]],
        "all_numbers_ranked": [int(n) for n in ranked],
    }


def parameter_cutoff(last_observed_contest: int) -> int:
    """Last contest whose outcome may be used to fit regression coefficients."""
    last = _integer(last_observed_contest, "last_observed_contest")
    if last < REFIT_ANCHOR:
        raise ValueError("The frozen refit schedule starts at observed contest 2479")
    return REFIT_ANCHOR + REFIT_EVERY * ((last - REFIT_ANCHOR) // REFIT_EVERY)


def predict_ridge(
    targets: np.ndarray,
    *,
    contest_number: int,
    ticket_size: int = 20,
) -> dict[str, Any]:
    """Fit the scheduled Ridge block and forecast only the immediate next draw.

    For history through draw 3099 this fits target draws 201..3079 and uses
    draws 3099, 3098 and 3097 as the forecast input. It does not refit through
    3099, fabricate a future target, use calendar features or consult a result
    of the requested draw. Historical replay must pass a prefix ending at t-1.

    The returned object is JSON serializable. ``model_joint_probability`` is
    deliberately null: marginals cannot be multiplied into a jackpot chance.
    """
    contest = _integer(contest_number, "contest_number")
    size = _integer(ticket_size, "ticket_size")
    if not DRAW_SIZE <= size <= 20:
        raise ValueError("ticket_size must be between 6 and 20")
    y = validate_targets(targets)
    if contest != len(y) + 1:
        raise ValueError(
            f"Only the immediate next contest {len(y) + 1} can be predicted; "
            "pass exactly the observed history through t-1"
        )
    cutoff = parameter_cutoff(len(y))
    # The first design row is the input for target draw 201. Lag order is
    # latest first and each lag contributes all 60 binary indicators.
    x_train = np.concatenate(
        [y[WARMUP - lag : cutoff - lag] for lag in (1, 2, 3)], axis=1
    )
    x_forecast = np.concatenate([y[-lag] for lag in (1, 2, 3)]).reshape(1, -1)
    estimator = Ridge(alpha=ALPHA, fit_intercept=True, solver="cholesky")
    with threadpool_limits(limits=2):
        estimator.fit(x_train, y[WARMUP:cutoff])
        raw = estimator.predict(x_forecast)
    marginals = coherent_probabilities(np.clip(raw, 1e-6, 1.0 - 1e-6))[0]
    ranking = rank_marginals(marginals, contest_number=contest, ticket_size=size)
    return {
        "model": "ridge",
        "ticket_size": size,
        **ranking,
        "marginal_probabilities": marginals.tolist(),
        "model_joint_probability": None,
        "metadata": {
            "protocol_id": PROTOCOL_ID,
            "contest_number": contest,
            "history_first_contest": 1,
            "last_observed_contest": len(y),
            "parameter_training_first_contest": WARMUP + 1,
            "parameter_training_last_contest": cutoff,
            "training_sample_count": cutoff - WARMUP,
            "feature_contests_latest_first": [len(y), len(y) - 1, len(y) - 2],
            "feature_count": 180,
            "ridge_alpha": ALPHA,
            "fit_intercept": True,
            "solver": "cholesky",
            "warmup": WARMUP,
            "refit_every": REFIT_EVERY,
            "refit_anchor_index_zero_based": REFIT_ANCHOR,
            "tie_seed": SEED,
            "tie_policy": "exact ties only; SeedSequence([20261228, contest])",
            "probability_semantics": "model inclusion marginals; no joint distribution",
            "sum_of_marginals": float(marginals.sum()),
            "calendar_or_lunar_features_used": False,
        },
    }
