"""Decision layer for containing an unordered draw inside a larger set.

This module leaves the version-0.3 forecasting distributions unchanged.  It
selects a set A of ``ticket_size`` distinct numbers from a forecast over draws
S of size ``draw_size``.  The objective is model-implied P(S is a subset of A),
not the sum of marginal inclusion probabilities.  No outcome is an input.

For conditional-Bernoulli component c with logits a_c,

    P_c(S subset A) = e_k(exp(a_c[A])) / e_k(exp(a_c)),
    P_c(|S intersect A|=j) = e_j(exp(a_c[A]))
                              e_(k-j)(exp(a_c[outside A])) / e_k(exp(a_c)).

All ESPs are evaluated in log space.  A single component is optimized exactly
by its largest logits.  A mixture uses deterministic multistart one-swap search
and does not in general have a global-optimality certificate.  The reported
upper bound sums the individual component maxima; its gap is an optimization
bound under the model, not a statistical confidence interval.

Number labels returned to callers are 1-based.  ``tie_order`` is an optional
0-based permutation in priority order: a uniform forecast selects its first m
entries.  Forecast arrays are copied and made read-only on construction.
"""
from __future__ import annotations

import math
import operator

import numpy as np

from .set_distribution import inclusion_probabilities, log_normalizer


def _integer(value, name, minimum=0, maximum=None):
    if isinstance(value, (bool, np.bool_)):
        raise TypeError(f"{name} must be an integer")
    try:
        number = operator.index(value)
    except TypeError as exc:
        raise TypeError(f"{name} must be an integer") from exc
    if number < minimum or (maximum is not None and number > maximum):
        raise ValueError(f"{name} is outside its permitted range")
    return number


def _real_array(value, name):
    original = np.asarray(value)
    if not np.issubdtype(original.dtype, np.number) or np.iscomplexobj(original):
        raise TypeError(f"{name} must contain real numeric values")
    array = np.asarray(original, dtype=np.float64)
    if not np.isfinite(array).all():
        raise ValueError(f"{name} must contain only finite values")
    return array


def _log_esps(log_values, max_degree):
    """All log ESP coefficients through max_degree; arbitrary leading axes."""
    values = np.asarray(log_values, dtype=np.float64)
    dp = np.full(values.shape[:-1] + (max_degree + 1,), -np.inf)
    dp[..., 0] = 0.0
    for i in range(values.shape[-1]):
        upper = min(max_degree, i + 1)
        dp[..., 1:upper + 1] = np.logaddexp(
            dp[..., 1:upper + 1], dp[..., :upper] + values[..., i:i + 1])
    return dp


def _readonly(array):
    result = np.array(array, copy=True)
    result.flags.writeable = False
    return result


class TicketSelector:
    """Cached exact scoring and deterministic selection for one forecast."""

    def __init__(self, weights, component_logits, draw_size=6):
        logits = _real_array(component_logits, "component_logits")
        if logits.ndim == 1:
            logits = logits[None, :]
        if logits.ndim != 2 or 0 in logits.shape:
            raise ValueError("component_logits must have shape (n,) or (components,n)")
        self.n_numbers = logits.shape[1]
        self.draw_size = _integer(draw_size, "draw_size", maximum=self.n_numbers)
        if weights is None:
            if len(logits) != 1:
                raise ValueError("weights are required for multiple components")
            weights = [1.0]
        weights = _real_array(weights, "weights")
        if weights.ndim == 0 and len(logits) == 1:
            weights = weights.reshape(1)
        if weights.shape != (len(logits),) or (weights < 0).any():
            raise ValueError("weights must provide one nonnegative value per component")
        total = weights.sum()
        if not np.isfinite(total) or total <= 0:
            raise ValueError("weights must have a finite positive total")
        with np.errstate(over="ignore", invalid="ignore"):
            centered = logits - logits.max(axis=1, keepdims=True)
        if not np.isfinite(centered).all():
            raise ValueError("the logit range exceeds float64 arithmetic")
        self.weights = _readonly(weights / total)
        self.component_logits = _readonly(centered)
        self._active = np.flatnonzero(self.weights > 0)
        with np.errstate(divide="ignore"):
            self._log_weights = _readonly(np.log(self.weights))
        self._log_normalizers = _readonly(np.asarray(log_normalizer(centered, self.draw_size)))
        self._component_marginals_cache = None
        self._marginals_cache = None

    @property
    def component_marginals(self):
        if self._component_marginals_cache is None:
            self._component_marginals_cache = _readonly(
                inclusion_probabilities(self.component_logits, self.draw_size))
        return self._component_marginals_cache

    @property
    def marginals(self):
        if self._marginals_cache is None:
            self._marginals_cache = _readonly(self.weights @ self.component_marginals)
        return self._marginals_cache

    def _indices(self, selected_numbers):
        numbers = [_integer(value, "selected number", 1, self.n_numbers)
                   for value in selected_numbers]
        if len(set(numbers)) != len(numbers):
            raise ValueError("selected_numbers must contain distinct numbers")
        return np.array(sorted(value - 1 for value in numbers), dtype=np.int64)

    def _log_coverage_indices(self, selected):
        inside = _log_esps(self.component_logits[:, selected], self.draw_size)[:, self.draw_size]
        value = float(np.logaddexp.reduce(self._log_weights + inside - self._log_normalizers))
        if value > 1e-9:
            raise ArithmeticError("computed coverage probability exceeds one")
        return min(0.0, value)

    def log_probability_complete_coverage(self, selected_numbers):
        """Exact log model probability that all drawn numbers are selected."""
        return self._log_coverage_indices(self._indices(selected_numbers))

    def probability_complete_coverage(self, selected_numbers):
        return math.exp(self.log_probability_complete_coverage(selected_numbers))

    def distribution_of_hits(self, selected_numbers):
        """Exact model PMF for 0,1,...,draw_size hits; no realized draw needed."""
        selected = self._indices(selected_numbers)
        outside = np.setdiff1d(np.arange(self.n_numbers), selected, assume_unique=True)
        inside_esp = _log_esps(self.component_logits[:, selected], self.draw_size)
        outside_esp = _log_esps(self.component_logits[:, outside], self.draw_size)
        component_logs = (inside_esp + outside_esp[:, ::-1]
                          - self._log_normalizers[:, None])
        logs = np.logaddexp.reduce(component_logs + self._log_weights[:, None], axis=0)
        result = np.exp(logs)
        total = float(result.sum())
        if not np.isfinite(total) or abs(total - 1) > 1e-8:
            raise ArithmeticError("hit probabilities failed their normalization check")
        # Only remove floating-point accumulation error from the ESP identity.
        return result / total

    def _priority(self, tie_order):
        if tie_order is None:
            order = np.arange(self.n_numbers)
        else:
            order = np.array([_integer(x, "tie_order entry", 0, self.n_numbers - 1)
                              for x in tie_order], dtype=np.int64)
            if order.shape != (self.n_numbers,) or len(np.unique(order)) != self.n_numbers:
                raise ValueError("tie_order must be a 0-based permutation of all items")
        return np.argsort(order)

    @staticmethod
    def _top(values, count, priority):
        return np.sort(np.lexsort((priority, -values))[:count])

    def _swap_scores(self, selected):
        """Score every remove-one/add-one neighbor simultaneously.

        For each removed r, compute ESPs of A without r once.  Each replacement
        q then costs one logaddexp, not another full ESP over the candidate set.
        """
        count = len(selected)
        outside = np.setdiff1d(np.arange(self.n_numbers), selected, assume_unique=True)
        if len(outside) == 0:
            return np.empty((count, 0)), outside
        mask = ~np.eye(count, dtype=bool)
        remaining = np.broadcast_to(selected, (count, count))[mask].reshape(count, count - 1)
        coefficients = _log_esps(self.component_logits[:, remaining], self.draw_size)
        replacement_logs = np.logaddexp(
            coefficients[:, :, self.draw_size, None],
            coefficients[:, :, self.draw_size - 1, None]
            + self.component_logits[:, None, outside])
        component_scores = replacement_logs - self._log_normalizers[:, None, None]
        scores = np.logaddexp.reduce(component_scores + self._log_weights[:, None, None], axis=0)
        return scores, outside

    def select(self, ticket_size=9, max_iterations=25, improvement_tolerance=1e-12, tie_order=None):
        """Select without outcomes; single-component exact, mixtures heuristic.

        Starts comprise top mixture marginals and each positive-weight
        component's exact optimum, with duplicate sets removed.  Only swaps
        improving the log objective beyond improvement_tolerance are accepted.
        ``iterations`` counts accepted swaps across all starts.  A final
        neighborhood check identifies an iteration-budget termination.
        """
        size = _integer(ticket_size, "ticket_size", self.draw_size, self.n_numbers)
        max_iterations = _integer(max_iterations, "max_iterations")
        tolerance = float(improvement_tolerance)
        if not math.isfinite(tolerance) or tolerance < 0:
            raise ValueError("improvement_tolerance must be finite and nonnegative")
        priority = self._priority(tie_order)
        marginal_baseline = self._top(self.marginals, size, priority)
        marginal_logp = self._log_coverage_indices(marginal_baseline)
        component_tops = np.stack([self._top(row, size, priority) for row in self.component_logits])
        top_logits = np.take_along_axis(self.component_logits, component_tops, axis=1)
        own_maximum_logs = _log_esps(top_logits, self.draw_size)[:, self.draw_size] - self._log_normalizers
        upper_logp = min(0.0, float(np.logaddexp.reduce(self._log_weights + own_maximum_logs)))
        best = marginal_baseline.copy()
        best_logp = marginal_logp
        best_component_logp = -np.inf
        best_component_numbers = None
        seeds = [("marginals", marginal_baseline)]
        seen = {tuple(marginal_baseline)}
        for component in self._active:
            selected = component_tops[component]
            score = self._log_coverage_indices(selected)
            if score > best_component_logp:
                best_component_logp, best_component_numbers = score, selected.copy()
            if score > best_logp:
                best, best_logp = selected.copy(), score
            key = tuple(selected)
            if key not in seen:
                seeds.append((f"component_{int(component)}", selected.copy()))
                seen.add(key)
        common_component_optimum = all(np.array_equal(component_tops[self._active[0]], component_tops[i])
                                       for i in self._active)
        exact = len(self._active) == 1 or size == self.n_numbers or self.draw_size == 0 or common_component_optimum
        diagnostics = []
        accepted = rounds = 0
        best_verified = exact
        if exact:
            best = component_tops[self._active[0]].copy()
            best_logp = self._log_coverage_indices(best)
            method = "single_component_exact_top_logits" if len(self._active) == 1 else "shared_component_exact_optimum"
        else:
            method = "mixture_multistart_one_swap"
            for label, start in seeds:
                current = start.copy()
                current_logp = self._log_coverage_indices(current)
                moves = 0
                verified = False
                for _ in range(max_iterations):
                    scores, outside = self._swap_scores(current)
                    rounds += 1
                    position = np.unravel_index(np.argmax(scores), scores.shape)
                    candidate_score = float(scores[position])
                    if candidate_score <= current_logp + tolerance:
                        verified = True
                        break
                    candidate = current.copy()
                    candidate[position[0]] = outside[position[1]]
                    candidate.sort()
                    # The exact objective is reevaluated for the accepted set;
                    # this also guards against roundoff in the swap identity.
                    recomputed = self._log_coverage_indices(candidate)
                    if recomputed <= current_logp + tolerance:
                        verified = True
                        break
                    current, current_logp = candidate, recomputed
                    moves += 1
                if not verified:
                    scores, _ = self._swap_scores(current)
                    rounds += 1
                    verified = bool(np.max(scores) <= current_logp + tolerance)
                accepted += moves
                if current_logp > best_logp or (current_logp == best_logp and verified and not best_verified):
                    best, best_logp, best_verified = current.copy(), current_logp, verified
                diagnostics.append({"seed": label, "start_numbers": (start + 1).tolist(),
                                    "final_log_probability_complete_coverage": current_logp,
                                    "iterations": moves, "local_optimum_verified": verified})
        probability = math.exp(best_logp)
        upper_probability = max(probability, math.exp(upper_logp))
        numbers = (best + 1).tolist()
        hits = self.distribution_of_hits(numbers)
        return {"selected_numbers": numbers, "ticket_size": size, "draw_size": self.draw_size,
                "log_probability_complete_coverage": best_logp,
                "probability_complete_coverage": probability,
                "distribution_of_hits": hits.tolist(),
                "expected_hits": float(np.arange(self.draw_size + 1) @ hits),
                "probability_scope": "model_implied",
                "method": method, "global_optimum_guaranteed": exact,
                "local_optimum_verified": best_verified,
                "baseline_marginal_numbers": (marginal_baseline + 1).tolist(),
                "baseline_marginal_probability_complete_coverage": math.exp(marginal_logp),
                "baseline_marginal_log_probability_complete_coverage": marginal_logp,
                "log_coverage_comparator": marginal_logp,
                "log_coverage_gain_vs_marginal": best_logp - marginal_logp,
                "best_component_baseline_numbers": (best_component_numbers + 1).tolist(),
                "best_component_baseline_log_probability_complete_coverage": best_component_logp,
                "upper_bound_probability_complete_coverage": upper_probability,
                "upper_bound_log_probability_complete_coverage": max(best_logp, upper_logp),
                "optimality_gap_upper_bound": max(0.0, upper_probability - probability),
                "optimality_gap_note": "optimization upper bound under the model; not a statistical confidence interval",
                "starts_evaluated": len(seeds) if not exact else 1,
                "iterations": accepted, "neighbor_search_rounds": rounds,
                "swap_candidates_evaluated": rounds * size * (self.n_numbers - size),
                "max_iterations_per_start": max_iterations, "improvement_tolerance": tolerance,
                "tie_order_convention": "0-based indices in priority order; selected_numbers are 1-based",
                "search_diagnostics": diagnostics}


def log_probability_complete_coverage(weights, component_logits, selected_numbers, draw_size=6):
    return TicketSelector(weights, component_logits, draw_size).log_probability_complete_coverage(selected_numbers)


def distribution_of_hits(weights, component_logits, selected_numbers, draw_size=6):
    return TicketSelector(weights, component_logits, draw_size).distribution_of_hits(selected_numbers)


def select_ticket(weights, component_logits, ticket_size=9, draw_size=6, max_iterations=25,
                  improvement_tolerance=1e-12, tie_order=None):
    return TicketSelector(weights, component_logits, draw_size).select(
        ticket_size=ticket_size, max_iterations=max_iterations,
        improvement_tolerance=improvement_tolerance, tie_order=tie_order)
