"""Ticket decisions shared by future inference and historical forecast replay."""
from __future__ import annotations

import numpy as np
from payday.lottery.ticket_selection import TicketSelector

from .consensus import combine_consensus
from .ridge import rank_marginals

DECISION_SEED = 20261229


def select_ensemble(weights, logits, *, contest: int, ticket_size: int) -> tuple[TicketSelector, dict]:
    selector = TicketSelector(weights, logits, draw_size=6)
    if selector.n_numbers != 60:
        raise ValueError("The engine requires a 60-number universe")
    priority = np.random.default_rng(np.random.SeedSequence([DECISION_SEED, contest, ticket_size])).permutation(60)
    decision = selector.select(ticket_size=ticket_size, max_iterations=25,
                               improvement_tolerance=1e-12, tie_order=priority)
    return selector, decision


def select_uniform(*, contest: int, ticket_size: int) -> list[int]:
    priority = np.random.default_rng(np.random.SeedSequence([DECISION_SEED, contest, ticket_size])).permutation(60)
    return sorted((priority[:ticket_size] + 1).tolist())


def consensus_decision(ensemble_decision, ridge_decision, ensemble_marginals,
                       ridge_marginals, *, ticket_size):
    return combine_consensus(ensemble_decision["selected_numbers"], ridge_decision["selected_numbers"],
                             ensemble_marginals, ridge_marginals, ticket_size=ticket_size)


def choose_from_distributions(method, *, contest, ticket_size, candidate_size,
                              weights=None, logits=None, ridge_marginals=None):
    """No outcome is accepted by this function; inputs are pre-draw distributions."""
    if method == "uniform":
        return {"selected_numbers": select_uniform(contest=contest, ticket_size=ticket_size),
                "decision": {"method": "uniform_seeded_selection", "seed": DECISION_SEED},
                "model_joint_probability": None, "model_marginals": None,
                "candidate_decisions": None}
    if method == "ridge":
        ranked = rank_marginals(ridge_marginals, contest_number=contest, ticket_size=ticket_size)
        return {"selected_numbers": ranked["selected_numbers"], "decision": ranked,
                "model_joint_probability": None, "model_marginals": list(ridge_marginals),
                "candidate_decisions": None}
    selection_size = candidate_size if method == "consensus" else ticket_size
    selector, ensemble = select_ensemble(weights, logits, contest=contest, ticket_size=selection_size)
    if method == "ensemble":
        return {"selected_numbers": ensemble["selected_numbers"], "decision": ensemble,
                "model_joint_probability": ensemble["probability_complete_coverage"],
                "model_marginals": selector.marginals.tolist(), "candidate_decisions": None}
    if method != "consensus":
        raise ValueError("Unknown method")
    ridge = rank_marginals(ridge_marginals, contest_number=contest, ticket_size=candidate_size)
    consensus = consensus_decision(ensemble, ridge, selector.marginals,
                                  ridge_marginals, ticket_size=ticket_size)
    return {"selected_numbers": consensus["selected_numbers"], "decision": consensus,
            "model_joint_probability": None, "model_marginals": None,
            "candidate_decisions": {"ensemble": ensemble, "ridge": ridge},
            "component_marginals": {"ensemble": selector.marginals.tolist(), "ridge": list(ridge_marginals)}}
