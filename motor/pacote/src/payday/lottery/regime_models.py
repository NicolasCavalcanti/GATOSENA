"""Causal frequency and regime models for fixed-cardinality lottery sets.

The Beta-frequency model uses posterior *marginal means* as working Bernoulli
probabilities and then conditions on the draw size.  This is a transparent
shrinkage estimator, not an exact Bayesian posterior for the joint set law.

The hidden Markov model has conditional-Bernoulli set emissions.  Forward-
backward smoothing is confined to ``fit``.  A forecast uses the filtered state
from the observed prefix and one transition; ``observe`` consumes the result
only after the forecast can be scored.  Emission and transition parameters are
held fixed between fits.  No future observation is used for filtering.
"""
from __future__ import annotations

from copy import deepcopy
import numpy as np
from scipy.optimize import minimize
from scipy.special import logsumexp

from .set_distribution import (
    inclusion_probabilities,
    log_normalizer,
    set_log_probability,
)


def _integer(value, label, minimum=1):
    if isinstance(value, (bool, np.bool_)) or int(value) != value or value < minimum:
        raise ValueError(f"{label} must be an integer >= {minimum}")
    return int(value)


def _rules(n_numbers, draw_size):
    n_numbers = _integer(n_numbers, "n_numbers", 2)
    draw_size = _integer(draw_size, "draw_size")
    if draw_size >= n_numbers:
        raise ValueError("draw_size must be smaller than n_numbers")
    return n_numbers, draw_size


def _targets(values, n_numbers, draw_size, *, min_rows=1):
    y = np.asarray(values, dtype=float)
    if y.ndim != 2 or y.shape[1] != n_numbers or len(y) < min_rows:
        raise ValueError(f"Expected at least {min_rows} rows with {n_numbers} indicators")
    if not np.isfinite(y).all() or not np.isin(y, [0.0, 1.0]).all():
        raise ValueError("Targets must be finite binary indicators")
    if not np.all(y.sum(axis=1) == draw_size):
        raise ValueError(f"Each target must contain exactly {draw_size} selected numbers")
    return y


class SetMixturePrediction:
    """Immutable snapshot of a proper mixture of fixed-size set distributions.

    Combining component marginals is valid for marginal scoring.  Set log-loss
    must use ``log_probability``: an average of logits represents a different
    distribution and is not the mixture forecast.
    """

    def __init__(self, weights, component_logits, draw_size=6):
        logits = np.asarray(component_logits, dtype=float)
        if logits.ndim == 1:
            logits = logits[None, :]
        if logits.ndim != 2 or not np.isfinite(logits).all():
            raise ValueError("component_logits must be a finite matrix")
        self.n_numbers, self.draw_size = _rules(logits.shape[1], draw_size)
        weights = np.asarray(weights, dtype=float)
        if weights.ndim != 1 or len(weights) != len(logits):
            raise ValueError("One mixture weight is required per component")
        if (not np.isfinite(weights).all() or (weights < 0).any()
                or not np.isfinite(weights.sum()) or weights.sum() <= 0):
            raise ValueError("Mixture weights must be finite, nonnegative and nonzero")
        self.weights = np.array(weights / weights.sum(), copy=True)
        self.component_logits = np.array(logits - logits.mean(axis=1, keepdims=True), copy=True)
        self._log_normalizers = np.asarray(log_normalizer(self.component_logits, self.draw_size))
        self._component_marginals = np.asarray(inclusion_probabilities(self.component_logits, self.draw_size))
        self._marginals = self.weights @ self._component_marginals
        for array in (self.weights, self.component_logits, self._log_normalizers,
                      self._component_marginals, self._marginals):
            array.setflags(write=False)

    @property
    def marginals(self):
        return self._marginals

    def log_probability(self, target):
        y = np.asarray(target, dtype=float)
        single = y.ndim == 1
        y = _targets(y[None, :] if single else y, self.n_numbers, self.draw_size)
        component_logp = y @ self.component_logits.T - self._log_normalizers[None, :]
        with np.errstate(divide="ignore"):
            result = logsumexp(component_logp + np.log(self.weights)[None, :], axis=1)
        return float(result[0]) if single else result

    def as_dict(self):
        return {"family": "mixture_of_conditional_bernoulli_sets", "draw_size": self.draw_size,
                "weights": self.weights.tolist(), "component_logits": self.component_logits.tolist(),
                "marginals": self.marginals.tolist()}


class BayesianFrequencyModel:
    """Beta-smoothed historical inclusion frequencies, conditioned on size k."""

    name = "bayesian_frequency"

    def __init__(self, prior_strength=600.0, n_numbers=60, draw_size=6):
        self.n_numbers, self.draw_size = _rules(n_numbers, draw_size)
        self.prior_strength = float(prior_strength)
        if not np.isfinite(self.prior_strength) or self.prior_strength <= 0:
            raise ValueError("prior_strength must be positive and finite")

    def fit(self, y):
        y = _targets(y, self.n_numbers, self.draw_size)
        self.counts_ = y.sum(axis=0)
        self.n_observed_ = len(y)
        self.fit_samples_ = len(y)
        return self

    def _require_fit(self):
        if not hasattr(self, "counts_"):
            raise RuntimeError("Fit the model on an observed prefix first")

    def predict_next(self):
        self._require_fit()
        mean = self.draw_size / self.n_numbers
        posterior_mean = (self.counts_ + self.prior_strength * mean) / (self.n_observed_ + self.prior_strength)
        logits = np.log(posterior_mean) - np.log1p(-posterior_mean)
        return SetMixturePrediction([1.0], logits, self.draw_size)

    def observe(self, y):
        self._require_fit()
        y = _targets(np.asarray(y)[None, :], self.n_numbers, self.draw_size)[0]
        self.counts_ = self.counts_ + y
        self.n_observed_ += 1
        return self

    def export_state(self):
        self._require_fit()
        return {"state_version": 1, "model": self.name,
                "parameters": {"prior_strength": self.prior_strength, "n_numbers": self.n_numbers, "draw_size": self.draw_size},
                "counts": self.counts_.tolist(), "n_observed": self.n_observed_, "fit_samples": self.fit_samples_,
                "interpretation": "Beta posterior marginal means followed by conditioning on fixed cardinality; not an exact joint Bayesian posterior"}

    @classmethod
    def from_state(cls, state):
        if state.get("state_version") != 1 or state.get("model") != cls.name:
            raise ValueError("Unsupported frequency-model state")
        model = cls(**state["parameters"])
        model.n_observed_ = _integer(state["n_observed"], "n_observed")
        model.fit_samples_ = _integer(state["fit_samples"], "fit_samples")
        counts = np.asarray(state["counts"], dtype=float)
        if (counts.shape != (model.n_numbers,) or not np.isfinite(counts).all()
                or (counts < 0).any() or (counts > model.n_observed_).any()
                or not np.all(counts == np.floor(counts))
                or counts.sum() != model.n_observed_ * model.draw_size
                or model.fit_samples_ > model.n_observed_):
            raise ValueError("Invalid frequency sufficient statistics")
        model.counts_ = counts.copy()
        return model


class MarkovSwitchingSetModel:
    """Regularized finite-state HMM with exact fixed-cardinality emissions.

    ``emission_prior_strength`` is the number of uniform pseudo-draws in each
    state's concave emission objective.  Transition pseudocounts keep all
    transitions positive; an extra diagonal pseudocount provides mild
    persistence.  These hyperparameters must be selected without the final test.
    """

    name = "markov_switching_set"

    def __init__(self, n_states=2, emission_prior_strength=600.0, max_iter=15,
                 n_numbers=60, draw_size=6, seed=20261228,
                 transition_pseudocount=2.0, sticky_pseudocount=4.0,
                 initial_pseudocount=1.0, optimizer_maxiter=80, tol=1e-6):
        self.n_numbers, self.draw_size = _rules(n_numbers, draw_size)
        self.n_states = _integer(n_states, "n_states", 2)
        self.max_iter = _integer(max_iter, "max_iter")
        self.optimizer_maxiter = _integer(optimizer_maxiter, "optimizer_maxiter")
        self.seed = _integer(seed, "seed", 0)
        for field, value, allow_zero in [("emission_prior_strength", emission_prior_strength, False),
                                          ("transition_pseudocount", transition_pseudocount, False),
                                          ("sticky_pseudocount", sticky_pseudocount, True),
                                          ("initial_pseudocount", initial_pseudocount, False),
                                          ("tol", tol, False)]:
            value = float(value)
            if not np.isfinite(value) or value < 0 or (value == 0 and not allow_zero):
                raise ValueError(f"Invalid {field}")
            setattr(self, field, value)

    def _fit_emission(self, counts, mass, starting):
        pseudo = self.emission_prior_strength
        sufficient = counts + pseudo * self.draw_size / self.n_numbers
        total = mass + pseudo

        def objective(raw):
            logits = raw - raw.mean()
            logz = float(log_normalizer(logits, self.draw_size))
            marginals = inclusion_probabilities(logits, self.draw_size)
            value = total * logz - sufficient @ logits
            gradient = total * marginals - sufficient
            # Remove the unidentifiable common logit shift from roundoff too.
            gradient = gradient - gradient.mean()
            return float(value), gradient

        result = minimize(objective, starting, method="L-BFGS-B", jac=True,
                          options={"maxiter": self.optimizer_maxiter, "ftol": 1e-11, "gtol": 1e-7})
        if not np.isfinite(result.fun) or not np.isfinite(result.x).all():
            raise RuntimeError("Nonfinite emission optimization")
        logits = result.x - result.x.mean()
        return logits, {"success": bool(result.success), "iterations": int(result.nit),
                        "message": str(result.message), "gradient_max_abs": float(np.max(np.abs(result.jac)))}

    def _emission_log_probability(self, y):
        return y @ self.component_logits_.T - np.asarray(log_normalizer(self.component_logits_, self.draw_size))[None, :]

    def _forward_backward(self, y, *, backward=True):
        loge = self._emission_log_probability(y)
        offsets = loge.max(axis=1)
        e = np.exp(loge - offsets[:, None])
        alpha = np.empty_like(e)
        scales = np.empty(len(y))
        prior = self.initial_probabilities_
        for t in range(len(y)):
            unnormalized = prior * e[t]
            scales[t] = unnormalized.sum()
            if scales[t] <= 0 or not np.isfinite(scales[t]):
                raise RuntimeError("Invalid forward filtering normalization")
            alpha[t] = unnormalized / scales[t]
            prior = alpha[t] @ self.transition_
        loglikelihood = float(np.sum(np.log(scales) + offsets))
        if not backward:
            return alpha, None, None, loglikelihood
        beta = np.ones_like(e)
        transitions = np.zeros((self.n_states, self.n_states))
        for t in range(len(y) - 2, -1, -1):
            next_emission = e[t + 1] * beta[t + 1]
            beta[t] = self.transition_ @ next_emission / scales[t + 1]
            joint = alpha[t, :, None] * self.transition_ * next_emission[None, :]
            transitions += joint / joint.sum()
        gamma = alpha * beta
        gamma /= gamma.sum(axis=1, keepdims=True)
        return alpha, gamma, transitions, loglikelihood

    def _transition_prior(self):
        return (np.full((self.n_states, self.n_states), self.transition_pseudocount)
                + np.eye(self.n_states) * self.sticky_pseudocount)

    def _penalized_objective(self, ll):
        uniform_logz = float(log_normalizer(np.zeros(self.n_numbers), self.draw_size))
        logz = np.asarray(log_normalizer(self.component_logits_, self.draw_size))
        expected_sum = self.draw_size / self.n_numbers * self.component_logits_.sum(axis=1)
        return float(ll + np.sum(self._transition_prior() * np.log(self.transition_))
                     + self.initial_pseudocount * np.log(self.initial_probabilities_).sum()
                     + self.emission_prior_strength * np.sum(expected_sum - logz + uniform_logz))

    def fit(self, y):
        y = _targets(y, self.n_numbers, self.draw_size, min_rows=max(2, self.n_states))
        rng = np.random.default_rng(self.seed)
        chunks = np.array_split(y, self.n_states)
        logits = []
        self.optimizer_diagnostics_ = []
        for chunk in chunks:
            start = rng.normal(0.0, 0.02, self.n_numbers)
            fitted, diagnostic = self._fit_emission(chunk.sum(axis=0), len(chunk), start)
            logits.append(fitted)
            self.optimizer_diagnostics_.append({"stage": "initialization", **diagnostic})
        self.component_logits_ = np.asarray(logits)
        self.transition_ = np.full((self.n_states, self.n_states), 0.2 / (self.n_states - 1))
        np.fill_diagonal(self.transition_, 0.8)
        self.initial_probabilities_ = np.full(self.n_states, 1.0 / self.n_states)
        self.converged_ = False
        self.stop_reason_ = "maximum_iterations"
        _, _, _, ll = self._forward_backward(y, backward=False)
        score = self._penalized_objective(ll)
        self.training_history_ = [{"iteration": 0, "log_likelihood": ll, "penalized_objective": score}]
        for iteration in range(1, self.max_iter + 1):
            _, gamma, transitions, _ = self._forward_backward(y)
            previous = (self.component_logits_.copy(), self.transition_.copy(), self.initial_probabilities_.copy())
            counts = transitions + self._transition_prior()
            self.transition_ = counts / counts.sum(axis=1, keepdims=True)
            pi = gamma[0] + self.initial_pseudocount
            self.initial_probabilities_ = pi / pi.sum()
            for state in range(self.n_states):
                self.component_logits_[state], diagnostic = self._fit_emission(
                    gamma[:, state] @ y, gamma[:, state].sum(), self.component_logits_[state])
                self.optimizer_diagnostics_.append({"stage": "em", "iteration": iteration, "state": state, **diagnostic})
            _, _, _, proposed_ll = self._forward_backward(y, backward=False)
            proposed_score = self._penalized_objective(proposed_ll)
            if proposed_score < score - 1e-8 * (1.0 + abs(score)):
                self.component_logits_, self.transition_, self.initial_probabilities_ = previous
                self.stop_reason_ = "nonimproving_penalized_step_rejected"
                break
            improvement = proposed_score - score
            score = proposed_score
            self.training_history_.append({"iteration": iteration, "log_likelihood": proposed_ll, "penalized_objective": score})
            if improvement <= self.tol * (1.0 + abs(score)):
                self.converged_ = True
                self.stop_reason_ = "penalized_objective_tolerance"
                break
        alpha, _, _, final_ll = self._forward_backward(y, backward=False)
        self.filtered_probabilities_ = alpha[-1].copy()
        self.n_observed_ = len(y)
        self.fit_samples_ = len(y)
        self.final_training_log_likelihood_ = final_ll
        return self

    def _require_fit(self):
        if not hasattr(self, "filtered_probabilities_"):
            raise RuntimeError("Fit the model on an observed prefix first")

    def predict_next(self):
        self._require_fit()
        weights = self.filtered_probabilities_ @ self.transition_
        return SetMixturePrediction(weights, self.component_logits_, self.draw_size)

    def observe(self, y):
        self._require_fit()
        y = _targets(np.asarray(y)[None, :], self.n_numbers, self.draw_size)[0]
        prior = self.filtered_probabilities_ @ self.transition_
        emission = np.asarray(set_log_probability(self.component_logits_, y, self.draw_size))
        logposterior = np.log(prior) + emission
        self.filtered_probabilities_ = np.exp(logposterior - logsumexp(logposterior))
        self.n_observed_ += 1
        return self

    def export_state(self):
        self._require_fit()
        parameters = {name: getattr(self, name) for name in (
            "n_states", "emission_prior_strength", "max_iter", "n_numbers", "draw_size", "seed",
            "transition_pseudocount", "sticky_pseudocount", "initial_pseudocount", "optimizer_maxiter", "tol")}
        return {"state_version": 1, "model": self.name, "parameters": parameters,
                "component_logits": self.component_logits_.tolist(), "transition": self.transition_.tolist(),
                "initial_probabilities": self.initial_probabilities_.tolist(),
                "filtered_probabilities": self.filtered_probabilities_.tolist(), "n_observed": self.n_observed_,
                "fit_samples": self.fit_samples_, "converged": self.converged_, "stop_reason": self.stop_reason_,
                "training_history": deepcopy(self.training_history_), "optimizer_diagnostics": deepcopy(self.optimizer_diagnostics_),
                "final_training_log_likelihood": self.final_training_log_likelihood_,
                "filtering_note": "Forecast uses filtered prefix probabilities times the transition matrix. Parameters held fixed between fits."}

    @classmethod
    def from_state(cls, state):
        if state.get("state_version") != 1 or state.get("model") != cls.name:
            raise ValueError("Unsupported regime-model state")
        model = cls(**state["parameters"])
        shape = (model.n_states, model.n_numbers)
        logits = np.asarray(state["component_logits"], dtype=float)
        if logits.shape != shape or not np.isfinite(logits).all():
            raise ValueError("Invalid emission logits in saved state")
        model.component_logits_ = logits - logits.mean(axis=1, keepdims=True)
        for key, attribute, expected_shape in [
            ("transition", "transition_", (model.n_states, model.n_states)),
            ("initial_probabilities", "initial_probabilities_", (model.n_states,)),
            ("filtered_probabilities", "filtered_probabilities_", (model.n_states,)),
        ]:
            value = np.asarray(state[key], dtype=float)
            invalid_sign = (value < 0).any() if key == "filtered_probabilities" else (value <= 0).any()
            if (value.shape != expected_shape or not np.isfinite(value).all() or invalid_sign
                    or not np.allclose(value.sum(axis=-1), 1.0, atol=1e-10, rtol=0)):
                raise ValueError(f"Invalid {key} in saved state")
            setattr(model, attribute, value.copy())
        model.n_observed_ = _integer(state["n_observed"], "n_observed")
        model.fit_samples_ = _integer(state["fit_samples"], "fit_samples")
        if model.fit_samples_ > model.n_observed_:
            raise ValueError("fit_samples exceeds observed history")
        model.converged_ = bool(state["converged"])
        model.stop_reason_ = str(state["stop_reason"])
        model.training_history_ = deepcopy(state["training_history"])
        model.optimizer_diagnostics_ = deepcopy(state["optimizer_diagnostics"])
        model.final_training_log_likelihood_ = float(state["final_training_log_likelihood"])
        return model
