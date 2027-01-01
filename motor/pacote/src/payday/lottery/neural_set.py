"""A temporal N-HiTS-inspired network for conditional 6-of-60 forecasts.

Three residual blocks pool only the historical TIME axis at rates (4, 2, 1).
Each block emits a backcast and (1, 2, 3) forecast knots per number, linearly
interpolated only along the three future contest horizons.  The 60 numbers
remain separate channels; their numerical labels are never interpolation time.
The ten exogenous inputs refer to the forecast origin and must be known then.

This is an adaptation, not a reproduction of the original univariate N-HiTS
benchmark.  Training averages exact conditional-Bernoulli set NLL over three
temporal horizons.  Model selection and public one-step predictions use only
horizon 1.  Three marginal horizon distributions are not claimed to form a
joint probability for a three-contest trajectory.

``train_end`` and ``validation_end`` are exclusive row bounds.  Training only
uses origins for which all three labels lie before ``train_end``; early
stopping only sees one-step labels before ``validation_end``.  Prediction at
row t reads Y[t-lookback:t] and exog[t], never Y[t:] or exog[t+1:].  The exogenous
scaler is fitted on exog[:train_end].  No lottery results or model are trained
when this module is imported.
"""
from __future__ import annotations

from dataclasses import asdict, dataclass
import json
import math
import operator
from pathlib import Path
from typing import Mapping

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

from .set_distribution import set_log_probability, torch_set_nll

ITEMS = 60
DRAW_SIZE = 6
EXOG_DIM = 10


def _integer(value, name):
    if isinstance(value, (bool, np.bool_)):
        raise TypeError(f"{name} must be an integer")
    try:
        return operator.index(value)
    except TypeError as exc:
        raise TypeError(f"{name} must be an integer") from exc


@dataclass(frozen=True)
class NeuralSetConfig:
    lookback: int = 64
    horizon: int = 3
    width: int = 64
    dropout: float = 0.1
    epochs: int = 25
    lr: float = 0.001
    weight_decay: float = 0.05
    batch_size: int = 128
    seed: int = 20261228
    patience: int = 5
    min_delta: float = 0.0
    gradient_clip: float = 1.0

    def __post_init__(self):
        for key in ("lookback", "horizon", "width", "epochs", "batch_size", "seed", "patience"):
            object.__setattr__(self, key, _integer(getattr(self, key), key))
        if self.lookback < 4 or self.horizon != 3 or self.width < 4:
            raise ValueError("Use lookback >=4, horizon=3, and width >=4")
        if not 1 <= self.epochs <= 25 or self.batch_size < 1 or self.patience < 1:
            raise ValueError("Use epochs in 1..25 and positive batch_size/patience")
        if not 0 <= self.seed < 2**63:
            raise ValueError("seed must lie in [0,2**63)")
        for key in ("dropout", "lr", "weight_decay", "min_delta", "gradient_clip"):
            value = float(getattr(self, key))
            if not math.isfinite(value):
                raise ValueError(f"{key} must be finite")
            object.__setattr__(self, key, value)
        if not 0 <= self.dropout < 1 or self.lr <= 0 or self.weight_decay < 0:
            raise ValueError("Invalid dropout, learning rate or weight decay")
        if self.min_delta < 0 or self.gradient_clip <= 0:
            raise ValueError("min_delta must be nonnegative and gradient_clip positive")


def _config(value):
    if value is None:
        return NeuralSetConfig()
    if isinstance(value, NeuralSetConfig):
        return value
    if not isinstance(value, Mapping):
        raise TypeError("config must be a NeuralSetConfig or mapping")
    values = dict(value)
    for alias, key in {"window": "lookback", "learning_rate": "lr"}.items():
        if alias in values:
            if key in values and values[key] != values[alias]:
                raise ValueError(f"Conflicting {alias}/{key}")
            values[key] = values.pop(alias)
    return NeuralSetConfig(**values)


def _shape(values, name, columns):
    shape = getattr(values, "shape", None)
    if shape is None:
        if not len(values):
            raise ValueError(f"{name} must be nonempty")
        shape = (len(values), len(values[0]))
    if len(shape) != 2 or shape[1] != columns or shape[0] < 1:
        raise ValueError(f"{name} must have shape (rows,{columns})")
    return int(shape[0])


def _valid_targets(values, name):
    if not np.isfinite(values).all() or not np.all((values == 0) | (values == 1)):
        raise ValueError(f"{name} must contain finite binary indicators")
    if not np.all(values.sum(axis=-1) == DRAW_SIZE):
        raise ValueError(f"{name} must contain exactly six selected numbers per row")


class TemporalSetBlock(nn.Module):
    def __init__(self, config: NeuralSetConfig, pool: int, knots: int):
        super().__init__()
        self.lookback, self.horizon, self.pool, self.knots = config.lookback, config.horizon, pool, knots
        pooled = (config.lookback + pool - 1) // pool
        self.mlp = nn.Sequential(
            nn.Linear(ITEMS * pooled + EXOG_DIM, config.width), nn.ReLU(),
            nn.Dropout(config.dropout), nn.Linear(config.width, config.width),
            nn.ReLU(), nn.Dropout(config.dropout),
        )
        self.backcast_head = nn.Linear(config.width, ITEMS * config.lookback)
        self.forecast_head = nn.Linear(config.width, ITEMS * knots)
        # Zero forecast heads make every initial 6-set equally probable.
        for head in (self.backcast_head, self.forecast_head):
            nn.init.zeros_(head.weight)
            nn.init.zeros_(head.bias)

    def forward(self, residual, exog):
        # residual: [batch, number/channel, historical contest]
        pooled = F.max_pool1d(residual, self.pool, stride=self.pool, ceil_mode=True)
        hidden = self.mlp(torch.cat((pooled.flatten(start_dim=1), exog), dim=1))
        backcast = self.backcast_head(hidden).reshape(-1, ITEMS, self.lookback)
        knots = self.forecast_head(hidden).reshape(-1, ITEMS, self.knots)
        forecast = F.interpolate(knots, size=self.horizon, mode="linear", align_corners=False)
        return backcast, forecast


class NeuralSetNetwork(nn.Module):
    """Inputs [batch,lookback,60] and [batch,10]; output [batch,3,60]."""
    def __init__(self, config=None):
        super().__init__()
        self.config = _config(config)
        self.blocks = nn.ModuleList([
            TemporalSetBlock(self.config, pool, knots)
            for pool, knots in ((4, 1), (2, 2), (1, 3))
        ])

    def forward(self, history, exog):
        if history.ndim != 3 or tuple(history.shape[1:]) != (self.config.lookback, ITEMS):
            raise ValueError("history must have shape (batch,lookback,60)")
        if exog.ndim != 2 or tuple(exog.shape) != (history.shape[0], EXOG_DIM):
            raise ValueError("exog must have shape (batch,10)")
        # Fixed null-distribution centering, not a fit on future observations.
        residual = ((history - DRAW_SIZE / ITEMS) / 0.3).transpose(1, 2)
        forecast = history.new_zeros((history.shape[0], ITEMS, self.config.horizon))
        for block in self.blocks:
            backcast, component = block(residual, exog)
            residual = residual - backcast
            forecast = forecast + component
        logits = forecast.transpose(1, 2)
        return logits - logits.mean(dim=-1, keepdim=True)


class NeuralSetForecaster:
    name = "nhits_adapted"

    def __init__(self, model, exog_mean, exog_scale, *, train_end, validation_end=None,
                 selected_epoch=None, train_history=None):
        self.model = model.cpu().eval()
        self.config = model.config
        self.exog_mean = np.asarray(exog_mean, dtype=np.float64)
        self.exog_scale = np.asarray(exog_scale, dtype=np.float64)
        if self.exog_mean.shape != (EXOG_DIM,) or self.exog_scale.shape != (EXOG_DIM,):
            raise ValueError("Scaler must have ten features")
        if not np.isfinite(self.exog_mean).all() or not np.isfinite(self.exog_scale).all() or np.any(self.exog_scale <= 0):
            raise ValueError("Invalid scaler")
        self.train_end = int(train_end)
        self.validation_end = None if validation_end is None else int(validation_end)
        self.selected_epoch = int(selected_epoch or self.config.epochs)
        self.train_history = list(train_history or [])
        self.training_samples = self.train_end - self.config.lookback - self.config.horizon + 1
        self.training_target_max_index = self.train_end - 1

    @property
    def best_epoch(self):
        return self.selected_epoch

    def predict_horizons(self, Y, exog, indices):
        """Return [origins,3,60] logits using each origin's available history."""
        n_y = _shape(Y, "Y", ITEMS)
        n_x = _shape(exog, "exog", EXOG_DIM)
        ids = np.atleast_1d(np.asarray(indices))
        if ids.ndim != 1 or (ids.size and not np.issubdtype(ids.dtype, np.integer)):
            raise ValueError("indices must be a one-dimensional sequence of integers")
        if not ids.size:
            return np.empty((0, self.config.horizon, ITEMS), dtype=np.float64)
        ids = ids.astype(np.int64, copy=False)
        if np.any(ids < self.config.lookback) or np.any(ids > n_y) or np.any(ids >= n_x):
            raise ValueError("Each origin needs a complete past window and its own exogenous row")
        output = []
        self.model.eval()
        with torch.inference_mode():
            for group in np.array_split(ids, max(1, math.ceil(len(ids) / self.config.batch_size))):
                # Slice each window BEFORE conversion/validation: Y[t:] is not read.
                histories = np.stack([np.asarray(Y[int(t)-self.config.lookback:int(t)], dtype=np.float32) for t in group])
                x = np.stack([np.asarray(exog[int(t)], dtype=np.float64) for t in group])
                _valid_targets(histories, "prediction history")
                if not np.isfinite(x).all():
                    raise ValueError("Requested exogenous rows must be finite")
                normalized = ((x - self.exog_mean) / self.exog_scale).astype(np.float32)
                if not np.isfinite(normalized).all():
                    raise ValueError("Exogenous scaling exceeds float32 arithmetic")
                prediction = self.model(torch.from_numpy(histories), torch.from_numpy(normalized))
                if not bool(torch.isfinite(prediction).all()):
                    raise ValueError("Network produced nonfinite logits")
                output.append(prediction.cpu().numpy().astype(np.float64))
        return np.concatenate(output, axis=0)

    def predict_logits(self, Y, exog, indices):
        """Return one-step [origins,60] logits; no target at an origin is read."""
        return self.predict_horizons(Y, exog, indices)[:, 0, :]

    def save(self, path):
        """Save CPU tensors and primitive metadata, compatible with weights_only."""
        path = Path(path)
        path.parent.mkdir(parents=True, exist_ok=True)
        payload = {
            "format_version": 1, "architecture": "nhits_temporal_set_v1",
            "config": asdict(self.config),
            "state_dict": {k: v.detach().cpu() for k, v in self.model.state_dict().items()},
            "exog_mean": self.exog_mean.tolist(), "exog_scale": self.exog_scale.tolist(),
            "train_end": self.train_end, "validation_end": self.validation_end,
            "selected_epoch": self.selected_epoch, "train_history": self.train_history,
            "torch_version": str(torch.__version__),
        }
        temporary = path.with_name(path.name + ".tmp")
        try:
            torch.save(payload, temporary)
            temporary.replace(path)
        finally:
            temporary.unlink(missing_ok=True)
        return path

    @classmethod
    def load(cls, path):
        payload = torch.load(Path(path), map_location="cpu", weights_only=True)
        if payload.get("format_version") != 1 or payload.get("architecture") != "nhits_temporal_set_v1":
            raise ValueError("Unsupported neural model artifact")
        with torch.random.fork_rng(devices=[]):
            model = NeuralSetNetwork(payload["config"])
        model.load_state_dict(payload["state_dict"], strict=True)
        return cls(model, payload["exog_mean"], payload["exog_scale"],
                   train_end=payload["train_end"], validation_end=payload["validation_end"],
                   selected_epoch=payload["selected_epoch"], train_history=payload["train_history"])


def train_neural(Y, exog, train_end, config=None, validation_end=None, output_dir=None):
    """Fit only the declared prefix and optionally select epochs on validation.

    With validation_end=None, exactly config.epochs are run.  For a subsequent
    refit, pass the selected_epoch from the development fit as config.epochs.
    If output_dir is supplied, write neural_set.pt and neural_training.json.
    """
    c = _config(config)
    n_y, n_x = _shape(Y, "Y", ITEMS), _shape(exog, "exog", EXOG_DIM)
    train_end = _integer(train_end, "train_end")
    if not c.lookback + c.horizon <= train_end <= min(n_y, n_x):
        raise ValueError("train_end must leave at least one complete training window")
    if validation_end is not None:
        validation_end = _integer(validation_end, "validation_end")
        if not train_end < validation_end <= min(n_y, n_x):
            raise ValueError("validation_end must be after train_end and within available rows")
    limit = validation_end if validation_end is not None else train_end
    # Never validate or convert target rows outside the permitted prefix.
    y = np.asarray(Y[:limit], dtype=np.float32)
    x = np.asarray(exog[:limit], dtype=np.float64)
    _valid_targets(y, "training/validation prefix")
    if not np.isfinite(x).all():
        raise ValueError("Training/validation exogenous rows must be finite")
    mean = x[:train_end].mean(axis=0)
    scale = x[:train_end].std(axis=0)
    scale[scale < 1e-8] = 1.0
    normalized = ((x - mean) / scale).astype(np.float32)
    if not np.isfinite(normalized).all():
        raise ValueError("Exogenous scaling exceeds float32 arithmetic")
    origins = np.arange(c.lookback, train_end - c.horizon + 1)
    history = torch.from_numpy(np.stack([y[t-c.lookback:t] for t in origins]))
    target = torch.from_numpy(np.stack([y[t:t+c.horizon] for t in origins]))
    current_x = torch.from_numpy(normalized[origins])
    if validation_end is not None:
        val_origins = np.arange(train_end, validation_end)
        val_history = torch.from_numpy(np.stack([y[t-c.lookback:t] for t in val_origins]))
        val_x = torch.from_numpy(normalized[val_origins])
        val_y = y[val_origins]
    else:
        val_origins = None
    torch.set_num_threads(1)
    deterministic_before = torch.are_deterministic_algorithms_enabled()
    logs, best_state, best_loss, best_epoch, stale = [], None, math.inf, None, 0
    try:
        torch.use_deterministic_algorithms(True)
        with torch.random.fork_rng(devices=[]):
            torch.manual_seed(c.seed)
            model = NeuralSetNetwork(c).cpu()
            optimizer = torch.optim.AdamW(model.parameters(), lr=c.lr, weight_decay=c.weight_decay)
            generator = torch.Generator(device="cpu").manual_seed(c.seed)
            for epoch in range(1, c.epochs + 1):
                model.train()
                running = 0.0
                for batch in torch.randperm(len(origins), generator=generator).split(c.batch_size):
                    optimizer.zero_grad(set_to_none=True)
                    logits = model(history[batch], current_x[batch])
                    loss = torch_set_nll(logits.reshape(-1, ITEMS), target[batch].reshape(-1, ITEMS), k=DRAW_SIZE)
                    if not bool(torch.isfinite(loss)):
                        raise ValueError("Nonfinite training loss")
                    loss.backward()
                    norm = torch.nn.utils.clip_grad_norm_(model.parameters(), c.gradient_clip, error_if_nonfinite=True)
                    if not bool(torch.isfinite(norm)):
                        raise ValueError("Nonfinite gradient norm")
                    optimizer.step()
                    running += float(loss.detach()) * len(batch)
                row = {"epoch": epoch, "train_nll_horizons_mean": running / len(origins)}
                if val_origins is not None:
                    model.eval()
                    predictions = []
                    with torch.inference_mode():
                        for start in range(0, len(val_origins), c.batch_size):
                            predictions.append(model(val_history[start:start+c.batch_size], val_x[start:start+c.batch_size])[:, 0].numpy())
                    loss_val = float(-np.mean(set_log_probability(np.concatenate(predictions), val_y, k=DRAW_SIZE)))
                    if not math.isfinite(loss_val):
                        raise ValueError("Nonfinite validation loss")
                    row["validation_nll_h1"] = loss_val
                    if loss_val < best_loss - c.min_delta:
                        best_loss, best_epoch, stale = loss_val, epoch, 0
                        best_state = {key: value.detach().clone() for key, value in model.state_dict().items()}
                    else:
                        stale += 1
                logs.append(row)
                if val_origins is not None and stale >= c.patience:
                    break
            if best_state is not None:
                model.load_state_dict(best_state, strict=True)
            fitted = NeuralSetForecaster(model, mean, scale, train_end=train_end,
                                         validation_end=validation_end,
                                         selected_epoch=best_epoch or c.epochs, train_history=logs)
    finally:
        torch.use_deterministic_algorithms(deterministic_before)
    if output_dir is not None:
        out = Path(output_dir)
        out.mkdir(parents=True, exist_ok=True)
        fitted.save(out / "neural_set.pt")
        metadata = {"architecture": "nhits_temporal_set_v1", "config": asdict(c),
                    "train_end_exclusive": train_end, "validation_end_exclusive": validation_end,
                    "selected_epoch": fitted.selected_epoch, "training_samples": fitted.training_samples,
                    "training_target_max_index": fitted.training_target_max_index,
                    "evaluation_horizon": 1, "training_horizons": [1, 2, 3],
                    "scaler_fit_end_exclusive": train_end, "train_history": logs}
        (out / "neural_training.json").write_text(json.dumps(metadata, ensure_ascii=False, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return fitted
