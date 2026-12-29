"""Replay pre-draw historical distributions; never fit on the evaluated outcome."""
from __future__ import annotations

import csv
import hashlib
import json
from pathlib import Path

import numpy as np
from scipy.stats import binom

from .policy import select_ensemble, select_uniform, consensus_decision
from .ridge import rank_marginals
from .rules import exact_reference, prize_counts, integer

METHODS = ["uniform", "ensemble", "ridge", "consensus"]


def _holm(values):
    result, running = {}, 0.0
    ordered = sorted(values, key=values.get)
    for index, key in enumerate(ordered):
        running = max(running, (len(ordered) - index) * values[key])
        result[key] = min(1.0, running)
    return result


def replay_backtest(assets_dir="assets", *, ticket_size=20, candidate_size=None, output_directory=None):
    """Evaluate all four methods on archived 2480..3099 forecasts.

    Changing ticket sizes is a retrospective exploratory analysis. These are
    separate historical predictions, not predictions from the final3099 refit.
    Output directory, when provided, must not already exist.
    """
    size = integer(ticket_size, "ticket_size", minimum=6, maximum=20)
    candidate = size if candidate_size is None else integer(candidate_size, "candidate_size", minimum=size, maximum=20)
    assets = Path(assets_dir)
    bundle = json.loads((assets / "bundle.json").read_text(encoding="utf-8"))
    history_path = (assets / bundle["historical_forecasts"]).resolve()
    if not history_path.is_relative_to(assets.resolve()):
        raise ValueError("Historical forecast file must be inside assets directory")
    output = Path(output_directory) if output_directory is not None else None
    if output is not None and output.exists():
        raise FileExistsError("Use a new output directory for a new backtest")
    with np.load(history_path, allow_pickle=False) as z:
        data = {key: np.array(z[key], copy=True) for key in z.files}
    contests, dates, y = data["contests"], data["dates"], data["targets"]
    weights, logits = data["ensemble_component_weights"], data["component_logits"]
    rp, ep = data["ridge_marginals"], data["ensemble_marginals"]
    n = len(contests)
    if n != 620 or not np.array_equal(contests, np.arange(2480, 3100)):
        raise ValueError("Expected the bundled 620 historical forecasts:2480..3099")
    if (y.shape != (n, 60) or not np.isin(y, [0, 1]).all() or not np.all(y.sum(axis=1) == 6)
            or rp.shape != (n, 60) or ep.shape != (n, 60)
            or weights.shape != (n, 6) or logits.shape != (n, 6, 60)):
        raise ValueError("Malformed historical forecast arrays")
    if any(not np.isfinite(value).all() for value in [rp, ep, weights, logits]):
        raise ValueError("Historical forecasts contain nonfinite values")
    tickets = np.empty((4, n, size), dtype=np.int64)
    hits = np.empty((4, n), dtype=np.int64)
    records = []
    max_marginal_difference = 0.0
    for index, contest in enumerate(contests):
        number = int(contest)
        selector, ensemble = select_ensemble(weights[index], logits[index], contest=number, ticket_size=size)
        max_marginal_difference = max(max_marginal_difference, float(np.max(np.abs(selector.marginals - ep[index]))))
        ridge = rank_marginals(rp[index], contest_number=number, ticket_size=size)
        if candidate == size:
            ensemble_candidates, ridge_candidates = ensemble, ridge
        else:
            _, ensemble_candidates = select_ensemble(weights[index], logits[index], contest=number, ticket_size=candidate)
            ridge_candidates = rank_marginals(rp[index], contest_number=number, ticket_size=candidate)
        consensus = consensus_decision(ensemble_candidates, ridge_candidates, ep[index], rp[index], ticket_size=size)
        selections = [select_uniform(contest=number, ticket_size=size), ensemble["selected_numbers"],
                      ridge["selected_numbers"], consensus["selected_numbers"]]
        # The realized outcome is consulted only after all four tickets exist.
        actual = set((np.flatnonzero(y[index]) + 1).tolist())
        for model_index, (method, selection) in enumerate(zip(METHODS, selections)):
            if len(selection) != size or len(set(selection)) != size or min(selection) < 1 or max(selection) > 60:
                raise ValueError("A decision produced an invalid ticket")
            matches = sorted(actual.intersection(selection))
            count = len(matches)
            tickets[model_index, index] = selection
            hits[model_index, index] = count
            records.append({"method": method, "contest": number, "date": str(dates[index]),
                            "ticket_size": size, "selected_numbers": " ".join(f"{v:02d}" for v in selection),
                            "actual_numbers": " ".join(f"{v:02d}" for v in sorted(actual)),
                            "matched_numbers": " ".join(f"{v:02d}" for v in matches), "hits": count,
                            "all_six_inside_ticket": count == 6, **prize_counts(size, count)})
    if max_marginal_difference > 1e-9:
        raise ValueError("Recomputed ensemble marginals disagree with archived forecasts")
    reference = exact_reference(size)
    p6 = reference["sena_probability"]["value"]
    metrics = {}
    for index, method in enumerate(METHODS):
        hist = np.bincount(hits[index], minlength=7)
        metrics[method] = {"n_contests": n, "sum_hits": int(hits[index].sum()),
                           "mean_hits": float(hits[index].mean()), "draws_by_exact_hits": hist.tolist(),
                           "six_hit_draws": int(hist[6]), "six_hit_rate": float(hist[6] / n),
                           "sena_p_value_one_sided": float(binom.sf(int(hist[6]) - 1, n, p6))}
    corrected = _holm({method: metrics[method]["sena_p_value_one_sided"] for method in METHODS[1:]})
    for method in METHODS:
        metrics[method]["sena_p_value_holm_three_models"] = corrected.get(method)
    summary = {
        "status": "complete", "analysis_status": "exploratory_reused_history",
        "method": "replay_of_pre_draw_historical_distributions", "training_performed": False,
        "contest_start": int(contests[0]), "contest_end": int(contests[-1]), "n_contests": n,
        "ticket_size": size, "consensus_candidate_size": candidate,
        "primary_endpoint": "number_of_draws_with_all_six_inside_the_selected_ticket",
        "metrics": metrics, "uniform_reference": reference,
        "historical_input_sha256": hashlib.sha256(history_path.read_bytes()).hexdigest(),
        "max_recomputed_marginal_difference": max_marginal_difference,
        "multiple_testing": "Holm across ensemble, Ridge and consensus for the primary endpoint only; not a project-wide correction",
        "interpretation": "Past results and model probabilities do not establish future predictive advantage. The final full-history refit is not used to score historical draws.",
    }
    if output is not None:
        output.mkdir(parents=True, exist_ok=False)
        with (output / "backtest.csv").open("w", encoding="utf-8", newline="") as handle:
            writer = csv.DictWriter(handle, fieldnames=list(records[0]))
            writer.writeheader()
            writer.writerows(records)
        np.savez_compressed(output / "tickets.npz", methods=np.asarray(METHODS), contests=contests,
                            dates=dates, tickets=tickets, hits=hits, targets=y)
        (output / "summary.json").write_text(json.dumps(summary, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
    return summary
