"""Exact Mega-Sena 6/60 rules and reproducible fair-draw simulation.

All probabilities here assume an independent, uniformly random six-number draw.
They describe complete tickets containing 6..20 numbers, not reduced wheels.
Price is an explicit caller-provided, dated amount in integer BRL cents.
"""
from __future__ import annotations

from collections.abc import Mapping
from datetime import date, datetime
from fractions import Fraction
import math
from numbers import Integral

POPULATION_SIZE = 60
DRAW_SIZE = 6
MAX_TICKET_SIZE = 20
MAX_SIMULATION_CONTESTS = 1_000_000
MAX_SIMULATION_REPLICATES = 1_000_000


def integer(value, name="value", minimum=0, maximum=None):
    """Validate an integer without coercing floats, text or booleans.

    Python and NumPy integer scalars are accepted. Booleans, including NumPy
    bool scalars, are not integers for this contract.
    """
    if isinstance(value, bool) or not isinstance(value, Integral):
        raise TypeError(f"{name} must be an integer (not a boolean)")
    result = int(value)
    if result < minimum or (maximum is not None and result > maximum):
        bounds = f"{minimum}..{maximum}" if maximum is not None else f">= {minimum}"
        raise ValueError(f"{name} must be {bounds}")
    return result


def _size(value):
    return integer(value, "ticket_size", DRAW_SIZE, MAX_TICKET_SIZE)


def _comb(n, k):
    return math.comb(n, k) if 0 <= k <= n else 0


def _price_date(value):
    if isinstance(value, datetime):
        raise TypeError("price_as_of must be a civil date, not datetime")
    if isinstance(value, date):
        return value.isoformat()
    if not isinstance(value, str):
        raise TypeError("price_as_of must be YYYY-MM-DD or datetime.date")
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("price_as_of must use canonical YYYY-MM-DD")
    return value


def _money_string(cents):
    # Integer arithmetic avoids decimal context rounding and floating money.
    units, remainder = divmod(cents, 100)
    return f"{units}.{remainder:02d}"


def exact_reference(ticket_size, *, price_per_simple_cents=None, price_as_of=None):
    """Return JSON-safe exact combinatorics plus float probability summaries.

    ``sena_probability.numerator/denominator`` is the reduced exact fraction;
    ``simple_combinations/total_outcomes`` is the unreduced equivalent. The
    seven entries of ``hit_distribution`` correspond to exactly 0..6 hits.
    Both price inputs must be supplied together or both omitted.
    """
    size = _size(ticket_size)
    denominator = math.comb(POPULATION_SIZE, DRAW_SIZE)
    combinations = math.comb(size, DRAW_SIZE)
    fraction = Fraction(combinations, denominator)
    p6 = float(fraction)
    pmf = [_comb(size, h) * _comb(POPULATION_SIZE - size, DRAW_SIZE - h) / denominator
           for h in range(DRAW_SIZE + 1)]
    inclusion = size / POPULATION_SIZE
    cost = None
    if (price_per_simple_cents is None) != (price_as_of is None):
        raise ValueError("price_per_simple_cents and price_as_of must be supplied together")
    if price_per_simple_cents is not None:
        cents = integer(price_per_simple_cents, "price_per_simple_cents", 0)
        dated = _price_date(price_as_of)
        total = cents * combinations
        cost = {
            "currency": "BRL",
            "price_per_simple_cents": cents,
            "price_per_simple_brl": _money_string(cents),
            "ticket_cost_cents": total,
            "ticket_cost_brl": _money_string(total),
            "price_as_of": dated,
            "source": "caller_supplied",
        }
    return {
        "ticket_size": size,
        "draw_size": DRAW_SIZE,
        "population_size": POPULATION_SIZE,
        "simple_combinations": combinations,
        "total_outcomes": denominator,
        "sena_probability": {
            "numerator": fraction.numerator,
            "denominator": fraction.denominator,
            "value": p6,
            "percent": 100 * p6,
            "one_in": 1 / p6,
        },
        "hit_distribution": pmf,
        "expected_hits": DRAW_SIZE * inclusion,
        "variance_hits": DRAW_SIZE * inclusion * (1 - inclusion)
                         * (POPULATION_SIZE - DRAW_SIZE) / (POPULATION_SIZE - 1),
        "cost": cost,
        "assumptions": "uniform independent 6-of-60 draws; complete ticket, no reduced wheel",
    }


def prize_counts(ticket_size, hits):
    """Count winning six-number sub-bets by prize tier for a complete ticket."""
    size = _size(ticket_size)
    h = integer(hits, "hits", 0, DRAW_SIZE)
    return {
        "sena": _comb(h, 6),
        "quina": _comb(h, 5) * _comb(size - h, 1),
        "quadra": _comb(h, 4) * _comb(size - h, 2),
    }


def _numbers(values, name, minimum_length, maximum_length):
    if isinstance(values, (str, bytes, bytearray, Mapping)):
        raise TypeError(f"{name} must be an iterable of integer number labels")
    try:
        raw = list(values)
    except TypeError as exc:
        raise TypeError(f"{name} must be an iterable of integer number labels") from exc
    if not minimum_length <= len(raw) <= maximum_length:
        raise ValueError(f"{name} must contain {minimum_length}..{maximum_length} numbers")
    numbers = [integer(n, f"{name} number", 1, POPULATION_SIZE) for n in raw]
    if len(set(numbers)) != len(numbers):
        raise ValueError(f"{name} must contain distinct numbers")
    return sorted(numbers)


def score_ticket(ticket, actual):
    """Validate and score a selected 6..20-number ticket against six results."""
    selected = _numbers(ticket, "ticket", DRAW_SIZE, MAX_TICKET_SIZE)
    result = _numbers(actual, "actual", DRAW_SIZE, DRAW_SIZE)
    matched = sorted(set(selected).intersection(result))
    return {
        "selected_numbers": selected,
        "actual_numbers": result,
        "matched_numbers": matched,
        "hits": len(matched),
        "prize_counts": prize_counts(len(selected), len(matched)),
    }


def simulate_null(ticket_size=20, *, contests=620, replicates=100000, seed=20261229):
    """Simulate iid fair-draw hit counts using a multinomial sufficient statistic.

    One row is one experiment of ``contests`` independent draws. Sampling its
    seven hit-count categories is distribution-equivalent to drawing all the
    individual outcomes and uses O(replicates), not O(contests*replicates), RAM.
    At the caps, the count matrix occupies approximately 56 MB. Results are
    summary statistics; this function does not generate predictions or tickets.
    """
    size = _size(ticket_size)
    n = integer(contests, "contests", 1, MAX_SIMULATION_CONTESTS)
    r = integer(replicates, "replicates", 1, MAX_SIMULATION_REPLICATES)
    s = integer(seed, "seed", 0, 2**64 - 1)
    import numpy as np
    from scipy.stats import binom

    reference = exact_reference(size)
    pmf = np.asarray(reference["hit_distribution"], dtype=np.float64)
    rng = np.random.default_rng(s)
    counts = rng.multinomial(n, pmf, size=r)
    sena_counts = counts[:, DRAW_SIZE]
    mean_hits = (counts @ np.arange(DRAW_SIZE + 1)) / n
    p6 = reference["sena_probability"]["value"]
    exact_one = -math.expm1(n * math.log1p(-p6))
    mc_one = float(np.mean(sena_counts >= 1))
    mc_two = float(np.mean(sena_counts >= 2))
    mc_three = float(np.mean(sena_counts >= 3))
    standard_error = math.sqrt(mc_one * (1 - mc_one) / r)
    means_quantiles = np.quantile(mean_hits, [.025, .975]).tolist()
    sena_quantiles = np.quantile(sena_counts, [.025, .975]).tolist()
    return {
        "ticket_size": size,
        "replicates": r,
        "contests_per_replicate": n,
        "seed": s,
        "method": "multinomial counts of 0..6 hits, equivalent to independent hypergeometric draws",
        "mean_hits": float(mean_hits.mean()),
        "mean_senas": float(sena_counts.mean()),
        "probability_at_least_one_sena": mc_one,
        "probability_at_least_two_senas": mc_two,
        "probability_at_least_three_senas": mc_three,
        "monte_carlo_standard_error_at_least_one": standard_error,
        "mean_hits_quantiles_025_975": means_quantiles,
        "sena_count_quantiles_025_975": sena_quantiles,
        "quantiles": {"levels": [.025, .975], "mean_hits": means_quantiles,
                      "sena_count": sena_quantiles},
        "exact_reference": {
            "probability_six_per_contest": p6,
            "expected_hits_per_contest": reference["expected_hits"],
            "expected_senas": n * p6,
            "probability_zero_senas": math.exp(n * math.log1p(-p6)),
            "probability_at_least_one_sena": exact_one,
            "probability_at_least_two_senas": float(binom.sf(1, n, p6)),
            "probability_at_least_three_senas": float(binom.sf(2, n, p6)),
            "sena_count_quantiles_025_975": [int(x) for x in binom.ppf([.025, .975], n, p6)],
            "monte_carlo_standard_error_at_least_one": math.sqrt(exact_one * (1 - exact_one) / r),
            "monte_carlo_standard_error_mean_hits": math.sqrt(reference["variance_hits"] / (n * r)),
            "monte_carlo_standard_error_mean_senas": math.sqrt(n * p6 * (1 - p6) / r),
        },
        "interpretation": "fair-draw reference simulation; no fitted model or improvement in real odds is inferred",
    }
