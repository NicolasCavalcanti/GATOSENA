"""Exact balanced rank consensus for two equal-size lottery selections.

The objective is a composition score, not a probability of winning. Common
numbers are retained. The remaining slots are split as evenly as possible
between the two exclusive groups; both orientations are considered when odd.

Primary: maximize the sum of equally weighted Borda scores within the union.
Secondary: maximize the smaller model-specific Borda sum.
Final tie-break: lexicographically smallest sorted tuple of number labels.

Primary-optimal choices include every item above each group's score boundary.
A dynamic program retains the lexicographically smallest representative for
each attainable Borda difference among the boundary ties. Nearest-sum search
then solves the secondary objective exactly. It does not enumerate every set.
"""
from __future__ import annotations

from bisect import bisect_left
import math
import operator

import numpy as np
from scipy.stats import rankdata


def _integer(value, label, low, high):
    if isinstance(value, (bool, np.bool_)):
        raise TypeError(f"{label} must be an integer")
    try:
        result = operator.index(value)
    except TypeError as exc:
        raise TypeError(f"{label} must be an integer") from exc
    if not low <= result <= high:
        raise ValueError(f"{label} must be between {low} and {high}")
    return int(result)


def _ticket(values, label, size=None):
    result = tuple(sorted(_integer(x, label, 1, 60) for x in values))
    if not result or len(set(result)) != len(result) or (size is not None and len(result) != size):
        qualifier = f"{size} " if size is not None else ""
        raise ValueError(f"{label} must contain {qualifier}distinct numbers")
    return result


def _marginals(values, label):
    original = np.asarray(values)
    if not np.issubdtype(original.dtype, np.number) or np.iscomplexobj(original):
        raise TypeError(f"{label} must contain real numeric probabilities")
    result = np.asarray(original, dtype=np.float64)
    if result.shape != (60,) or not np.isfinite(result).all():
        raise ValueError(f"{label} must contain 60 finite probabilities")
    if (result < 0).any() or (result > 1).any():
        raise ValueError(f"{label} probabilities must lie in [0,1]")
    return result


def _group_optima(group, quota, primary, difference):
    """Return primary maximum and a lex-min representative per difference.

    All arithmetic is integer: primary=2*Borda_E+2*Borda_R and
    difference=2*Borda_E-2*Borda_R. Primary/4 is the consensus score.
    """
    group = tuple(sorted(group))
    if quota == 0:
        return {"primary": 0, "variants": {0: ()}, "primary_optimal_count": 1,
                "boundary_size": 0, "boundary_take": 0}
    boundary = sorted((primary[n] for n in group), reverse=True)[quota - 1]
    fixed = tuple(n for n in group if primary[n] > boundary)
    tied = tuple(n for n in group if primary[n] == boundary)
    take = quota - len(fixed)
    # states[k][d] is the lexicographically smallest k-subset with difference d.
    states = [{0: ()}] + [{} for _ in range(take)]
    for index, number in enumerate(tied):
        delta = difference[number]
        for count in range(min(take, index + 1), 0, -1):
            for previous_delta, previous_tuple in states[count - 1].items():
                new_delta = previous_delta + delta
                candidate = previous_tuple + (number,)
                old = states[count].get(new_delta)
                if old is None or candidate < old:
                    states[count][new_delta] = candidate
    fixed_delta = sum(difference[n] for n in fixed)
    variants = {fixed_delta + d: tuple(sorted(fixed + selected))
                for d, selected in states[take].items()}
    return {"primary": sum(primary[n] for n in fixed) + take * boundary,
            "variants": variants, "primary_optimal_count": math.comb(len(tied), take),
            "boundary_size": len(tied), "boundary_take": take}


def combine_consensus(ensemble_ticket, ridge_ticket, ensemble_marginals,
                      ridge_marginals, ticket_size=20):
    """Return the exact optimum under the stated balanced-composition rules.

    Both input lists must have the same length and use labels in 1..60.
    The requested output size can be smaller, preserving the previous case
    of two nine-number lists combined into seven. Marginals have length 60.
    This method ranks the two supplied forecasts; it does not train a model,
    observe lottery outcomes, or infer a joint probability for their mixture.
    """
    size = _integer(ticket_size, "ticket_size", 1, 60)
    ensemble = _ticket(ensemble_ticket, "ensemble_ticket")
    ridge = _ticket(ridge_ticket, "ridge_ticket", len(ensemble))
    ep = _marginals(ensemble_marginals, "ensemble_marginals")
    rp = _marginals(ridge_marginals, "ridge_marginals")
    eset, rset = set(ensemble), set(ridge)
    common = tuple(sorted(eset & rset))
    exclusive_e = tuple(sorted(eset - rset))
    exclusive_r = tuple(sorted(rset - eset))
    universe = tuple(sorted(eset | rset))
    m, d = len(universe), size - len(common)
    if d < 0 or size > m:
        raise ValueError("ticket_size must permit retaining all common numbers and fit within the union")
    ids = np.asarray(universe, dtype=int) - 1
    erank = rankdata(-ep[ids], method="average")
    rrank = rankdata(-rp[ids], method="average")
    e2 = np.rint(2 * (m - erank)).astype(int)
    r2 = np.rint(2 * (m - rrank)).astype(int)
    epoints = {n: int(e2[i]) for i, n in enumerate(universe)}
    rpoints = {n: int(r2[i]) for i, n in enumerate(universe)}
    primary = {n: epoints[n] + rpoints[n] for n in universe}
    difference = {n: epoints[n] - rpoints[n] for n in universe}
    common_primary = sum(primary[n] for n in common)
    common_difference = sum(difference[n] for n in common)
    quotas = [(d // 2, d - d // 2)]
    if d % 2:
        quotas.append((d - d // 2, d // 2))
    feasible_count = sum(math.comb(len(exclusive_e), qe) * math.comb(len(exclusive_r), qr)
                         for qe, qr in quotas)
    best_key = best_ticket = best_quota = None
    quota_diagnostics = []
    maximum_primary = -1
    primary_optimal_count = 0
    for qe, qr in quotas:
        oe = _group_optima(exclusive_e, qe, primary, difference)
        ore = _group_optima(exclusive_r, qr, primary, difference)
        total_primary = common_primary + oe["primary"] + ore["primary"]
        count_primary = oe["primary_optimal_count"] * ore["primary_optimal_count"]
        if total_primary > maximum_primary:
            maximum_primary, primary_optimal_count = total_primary, count_primary
        elif total_primary == maximum_primary:
            primary_optimal_count += count_primary
        right_differences = sorted(ore["variants"])
        quota_best_key = None
        representatives_examined = 0
        for de, enumbers in oe["variants"].items():
            target = -common_difference - de
            i = bisect_left(right_differences, target)
            for j in (i - 1, i):
                if not 0 <= j < len(right_differences):
                    continue
                dr = right_differences[j]
                selected = tuple(sorted(common + enumbers + ore["variants"][dr]))
                delta = common_difference + de + dr
                # This equals min(sum(2*Borda_E), sum(2*Borda_R)).
                secondary_twice = (total_primary - abs(delta)) // 2
                key = (-total_primary, -secondary_twice, selected)
                representatives_examined += 1
                if quota_best_key is None or key < quota_best_key:
                    quota_best_key = key
                if best_key is None or key < best_key:
                    best_key, best_ticket, best_quota = key, selected, (qe, qr)
        quota_diagnostics.append({
            "ensemble_quota": qe, "ridge_quota": qr,
            "maximum_primary_score": total_primary / 4,
            "primary_optimal_set_count": count_primary,
            "ensemble_difference_states": len(oe["variants"]),
            "ridge_difference_states": len(ore["variants"]),
            "representatives_examined": representatives_examined,
            "best_selected_numbers": list(quota_best_key[2]),
            "best_secondary_score": -quota_best_key[1] / 2,
        })
    selected_set = set(best_ticket)
    etotal = sum(epoints[n] for n in best_ticket) / 2
    rtotal = sum(rpoints[n] for n in best_ticket) / 2
    details = [{
        "number": n, "selected": n in selected_set,
        "group": "common" if n in common else "ensemble_exclusive" if n in eset else "ridge_exclusive",
        "ensemble_rank_in_union": float(erank[i]), "ridge_rank_in_union": float(rrank[i]),
        "ensemble_borda": epoints[n] / 2, "ridge_borda": rpoints[n] / 2,
        "consensus_score": primary[n] / 4,
        "ensemble_input_marginal": float(ep[n - 1]), "ridge_input_marginal": float(rp[n - 1]),
    } for i, n in enumerate(universe)]
    return {
        "selected_numbers": list(best_ticket), "ticket_size": size,
        "input_list_size": len(ensemble),
        "common": list(common), "universe": list(universe),
        "exclusive_selected": {"ensemble": sorted(selected_set & set(exclusive_e)),
                               "ridge": sorted(selected_set & set(exclusive_r))},
        "quota": {"ensemble": best_quota[0], "ridge": best_quota[1]},
        "primary_score": (etotal + rtotal) / 2,
        "secondary_score": min(etotal, rtotal),
        "component_borda_sums": {"ensemble": etotal, "ridge": rtotal},
        "weights": {"ensemble": 0.5, "ridge": 0.5},
        "feasible_set_count": feasible_count,
        "primary_optimal_set_count": primary_optimal_count,
        "quota_diagnostics": quota_diagnostics, "details": details,
        "optimality": "exact_given_composition_constraints",
        "composition_rule": "retain all common numbers; split remaining slots as evenly as possible, considering both odd-quota orientations",
        "tie_break": "maximize smaller model Borda total, then lexicographically smallest sorted selection",
        "probability_interpretation": "None: this is rank consensus, not a joint probability or evidence of improved real odds.",
    }
