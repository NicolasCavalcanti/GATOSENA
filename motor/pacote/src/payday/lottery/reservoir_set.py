"""Causal Echo State Network with a regularized 60-logit readout.

The readout fits the local quadratic approximation around the uniform fixed-size
set distribution. Evaluation always uses its exact, normalized set likelihood.
"""
from __future__ import annotations
import json
from pathlib import Path
import numpy as np
from .training_features import causal_history_features


class ReservoirSetModel:
    def __init__(self, units=128, spectral_radius=.85, leak=.3, input_scale=.15,
                 ridge=100, shrink=.1, seed=20261228, burn_in=100):
        self.config = dict(units=units, spectral_radius=spectral_radius, leak=leak,
                           input_scale=input_scale, ridge=ridge, shrink=shrink,
                           seed=seed, burn_in=burn_in)

    def _states(self, x):
        state = np.zeros(self.config["units"])
        rows = []
        for row in x:
            state = (1-self.config["leak"])*state + self.config["leak"]*np.tanh(
                self.recurrent @ state + self.input_weights @ row + self.bias)
            rows.append(state.copy())
        return np.array(rows)

    def _design(self, targets, exogenous):
        raw = causal_history_features(targets, exogenous)
        x = (raw-self.mean)/self.scale
        x = np.clip(x, -8, 8)
        states = self._states(x)
        # Input features plus reservoir state; a separate intercept is regularized mildly.
        return np.column_stack([np.ones(len(x)), x, states])

    def fit(self, targets, exogenous, train_end):
        if not self.config["burn_in"] < train_end <= len(targets):
            raise ValueError("Insufficient chronological training history")
        used = np.asarray(targets[:train_end])
        if not np.isfinite(used).all() or not np.all((used == 0) | (used == 1)) or not np.all(used.sum(axis=1) == 6):
            raise ValueError("Training labels must all be valid 6/60 outcomes")
        raw = causal_history_features(targets[:train_end], exogenous[:train_end])
        start = self.config["burn_in"]
        self.mean = raw[start:].mean(axis=0)
        self.scale = np.maximum(raw[start:].std(axis=0), 1e-6)
        rng = np.random.default_rng(self.config["seed"])
        units = self.config["units"]
        w = rng.normal(size=(units, units))*(rng.random((units, units)) < .1)
        radius = float(np.max(np.abs(np.linalg.eigvals(w))))
        self.recurrent = w*self.config["spectral_radius"]/max(radius, 1e-9)
        self.input_weights = rng.normal(scale=self.config["input_scale"]/np.sqrt(raw.shape[1]), size=(units, raw.shape[1]))
        self.bias = rng.normal(scale=.05, size=units)
        design = self._design(targets[:train_end], exogenous[:train_end])[start:]
        centered = (np.asarray(targets[start:train_end])-.1)/(.1*.9*60/59)
        penalty = np.eye(design.shape[1])*self.config["ridge"]
        penalty[0, 0] = self.config["ridge"]*.01
        self.readout = np.linalg.solve(design.T @ design + penalty, design.T @ centered)
        self.fit_end = int(train_end)
        return self

    def predict_logits(self, targets, exogenous, indices):
        indices = np.asarray(indices, dtype=int)
        if indices.ndim != 1 or len(indices) == 0 or indices.min() < 0 or indices.max() >= len(targets):
            raise ValueError("Invalid prediction indices")
        # Truncation is an additional guard: no rows after the final forecast are needed.
        end = int(indices.max())+1
        logits = self._design(targets[:end], exogenous[:end])[indices] @ self.readout
        logits -= logits.mean(axis=1, keepdims=True)
        return logits*self.config["shrink"]

    def save(self, path):
        path = Path(path)
        np.savez_compressed(path, mean=self.mean, scale=self.scale, recurrent=self.recurrent,
                            input_weights=self.input_weights, bias=self.bias, readout=self.readout,
                            config_json=np.array(json.dumps(self.config)), fit_end=np.array(self.fit_end))

    @classmethod
    def load(cls, path):
        with np.load(path, allow_pickle=False) as data:
            model = cls(**json.loads(str(data["config_json"])))
            for key in ("mean", "scale", "recurrent", "input_weights", "bias", "readout"):
                setattr(model, key, data[key])
            model.fit_end = int(data["fit_end"])
        return model
