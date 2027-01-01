"""Exact probabilities for a fixed-cardinality, unordered set.

For logits ``a`` and a binary indicator vector ``y`` with exactly ``k`` ones,

    log P(y | a, |y|=k) = sum_i a_i y_i - log e_k(exp(a)),

where ``e_k`` is the elementary symmetric polynomial.  This is the
conditional-Bernoulli distribution, not a sequence of categorical draws.
Adding the same constant to every logit does not change the distribution.

The NumPy implementation accepts a vector ``(n,)`` or a batch ``(batch, n)``.
Scores return a Python float for a vector and a NumPy array for a batch.
Targets may broadcast along the batch dimension only.  All computations use
float64 and log-space dynamic programming; logits are never clipped.

Complexity is O(batch * n * k).  Normalizers need O(batch * k) memory; exact
marginals additionally retain prefix/suffix tables of O(batch * n * k).
The optional PyTorch loss imports torch only when called.
"""
from __future__ import annotations

import operator

import numpy as np


def _cardinality(k: int, n: int) -> int:
    if isinstance(k, (bool, np.bool_)):
        raise TypeError("k must be an integer, not a boolean")
    try:
        value = operator.index(k)
    except TypeError as exc:
        raise TypeError("k must be an integer") from exc
    if not 0 <= value <= n:
        raise ValueError(f"k must be between 0 and the number of items ({n})")
    return value


def _numeric_array(value, name: str) -> np.ndarray:
    original = np.asarray(value)
    if (not np.issubdtype(original.dtype, np.number)
            and not np.issubdtype(original.dtype, np.bool_)) or np.iscomplexobj(original):
        raise TypeError(f"{name} must contain real numeric values")
    array = np.asarray(original, dtype=np.float64)
    if array.ndim not in (1, 2) or 0 in array.shape:
        raise ValueError(f"{name} must have nonempty shape (n,) or (batch, n)")
    if not np.isfinite(array).all():
        raise ValueError(f"{name} must contain only finite values")
    return array


def _center(logits: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Subtract a harmless common offset without exponentiating the logits."""
    offset = np.max(logits, axis=-1, keepdims=True)
    with np.errstate(over="ignore", invalid="ignore"):
        shifted = logits - offset
    if not np.isfinite(shifted).all():
        raise ValueError("The logit range exceeds float64 arithmetic")
    return shifted, offset[:, 0]


def _rolling_log_normalizer(logits: np.ndarray, k: int) -> np.ndarray:
    batch, n = logits.shape
    dp = np.full((batch, k + 1), -np.inf, dtype=np.float64)
    dp[:, 0] = 0.0
    for i in range(n):
        upper = min(k, i + 1)
        # Both right-hand slices refer to the preceding prefix.  Assignment
        # occurs only after logaddexp has evaluated the whole right-hand side.
        dp[:, 1:upper + 1] = np.logaddexp(
            dp[:, 1:upper + 1], dp[:, :upper] + logits[:, i:i + 1])
    return dp[:, k]


def _score_result(values: np.ndarray, is_vector: bool):
    return float(values[0]) if is_vector else values


def log_normalizer(logits, k: int = 6):
    """Return ``log e_k(exp(logits))`` exactly up to floating-point error.

    Unlike a log probability, this value increases by ``k * c`` when a common
    constant ``c`` is added to the logits.  Use :func:`set_log_probability`
    instead of subtracting large uncentered terms yourself.
    """
    values = _numeric_array(logits, "logits")
    is_vector = values.ndim == 1
    batch = np.atleast_2d(values)
    k = _cardinality(k, batch.shape[1])
    if k == 0:
        return _score_result(np.zeros(batch.shape[0]), is_vector)
    shifted, offset = _center(batch)
    result = _rolling_log_normalizer(shifted, k) + k * offset
    return _score_result(result, is_vector)


def inclusion_probabilities(logits, k: int = 6) -> np.ndarray:
    """Return exact marginal inclusion probabilities, whose row sums are k.

    These are generally not ``sigmoid(logits)`` or ``k * softmax(logits)``.
    The result has exactly the same shape as ``logits``.  Final probabilities
    are bounded to [0,1] only to remove possible roundoff at deterministic
    limits; the logits and partition function are never clipped.
    """
    values = _numeric_array(logits, "logits")
    is_vector = values.ndim == 1
    batch = np.atleast_2d(values)
    size, n = batch.shape
    k = _cardinality(k, n)
    if k == 0 or k == n:
        result = np.full_like(batch, float(k == n))
        return result[0] if is_vector else result
    shifted, _ = _center(batch)
    prefix = np.full((size, n + 1, k + 1), -np.inf)
    suffix = np.full_like(prefix, -np.inf)
    prefix[:, :, 0] = 0.0
    suffix[:, :, 0] = 0.0
    for i in range(n):
        upper = min(k, i + 1)
        prefix[:, i + 1, 1:upper + 1] = np.logaddexp(
            prefix[:, i, 1:upper + 1],
            prefix[:, i, :upper] + shifted[:, i:i + 1])
    for i in range(n - 1, -1, -1):
        upper = min(k, n - i)
        suffix[:, i, 1:upper + 1] = np.logaddexp(
            suffix[:, i + 1, 1:upper + 1],
            suffix[:, i + 1, :upper] + shifted[:, i:i + 1])
    # A set containing i chooses k-1 other items.  Split those other items
    # between the prefix before i and the suffix after i.
    other_log_weights = prefix[:, :-1, :k] + suffix[:, 1:, k - 1::-1]
    log_excluding = np.logaddexp.reduce(other_log_weights, axis=-1)
    result = np.exp(shifted + log_excluding - prefix[:, n, k:k + 1])
    result = np.clip(result, 0.0, 1.0)
    return result[0] if is_vector else result


def set_log_probability(logits, target, k: int = 6):
    """Log probability of an unordered k-set, supplied as a binary vector.

    A target must have exactly k entries equal to 1 and all others equal to 0.
    A single target can broadcast against a batch of logits and vice versa.
    Item dimensions must match exactly; broadcasting a one-item target is not
    allowed.  Invalid targets raise an error rather than assigning them a score.
    """
    values = _numeric_array(logits, "logits")
    targets = _numeric_array(target, "target")
    if values.shape[-1] != targets.shape[-1]:
        raise ValueError("logits and target must have the same item dimension")
    k = _cardinality(k, values.shape[-1])
    if not np.all((targets == 0.0) | (targets == 1.0)):
        raise ValueError("target must be a binary multi-hot vector")
    if not np.all(np.sum(targets, axis=-1) == k):
        raise ValueError(f"every target must contain exactly {k} selected items")
    try:
        values, targets = np.broadcast_arrays(values, targets)
    except ValueError as exc:
        raise ValueError("logits and target batch dimensions cannot broadcast") from exc
    is_vector = values.ndim == 1
    batch, targets = np.atleast_2d(values), np.atleast_2d(targets)
    if k == 0 or k == batch.shape[1]:
        return _score_result(np.zeros(batch.shape[0]), is_vector)
    shifted, _ = _center(batch)
    result = np.sum(shifted * targets, axis=-1) - _rolling_log_normalizer(shifted, k)
    return _score_result(result, is_vector)


def torch_set_nll(logits, targets, k: int = 6, reduction: str = "mean"):
    """Differentiable exact negative log likelihood for PyTorch training.

    ``logits`` must be a floating-point tensor of shape (n,) or (batch,n).
    Targets may be tensors or real numeric arrays and follow the same binary
    and batch-broadcast rules as :func:`set_log_probability`.  Half-precision
    logits are promoted to float32 inside the DP; float64 remains float64.

    Impossible DP states are never inserted into the autograd graph.  In
    particular, this avoids the undefined gradient of logaddexp(-inf, -inf).
    The function uses no independent-Bernoulli approximation or logit clipping.
    """
    if reduction not in {"none", "mean", "sum"}:
        raise ValueError("reduction must be 'none', 'mean', or 'sum'")
    try:
        import torch
    except ImportError as exc:
        raise ImportError("torch_set_nll requires the optional PyTorch dependency") from exc
    if not isinstance(logits, torch.Tensor) or not logits.is_floating_point():
        raise TypeError("logits must be a floating-point torch.Tensor")
    if logits.ndim not in (1, 2) or 0 in logits.shape:
        raise ValueError("logits must have nonempty shape (n,) or (batch,n)")
    if not bool(torch.isfinite(logits).all()):
        raise ValueError("logits must contain only finite values")
    k = _cardinality(k, logits.shape[-1])
    target = torch.as_tensor(targets, device=logits.device)
    if target.is_complex():
        raise TypeError("targets must contain real numeric values")
    if target.ndim not in (1, 2) or 0 in target.shape:
        raise ValueError("targets must have nonempty shape (n,) or (batch,n)")
    if target.shape[-1] != logits.shape[-1]:
        raise ValueError("logits and targets must have the same item dimension")
    if not bool(torch.isfinite(target).all()):
        raise ValueError("targets must contain only finite values")
    if not bool(((target == 0) | (target == 1)).all()):
        raise ValueError("targets must be binary multi-hot vectors")
    if not bool((target.sum(dim=-1) == k).all()):
        raise ValueError(f"every target must contain exactly {k} selected items")
    work = logits if logits.dtype in (torch.float32, torch.float64) else logits.float()
    target = target.detach().to(dtype=work.dtype)
    try:
        work, target = torch.broadcast_tensors(work, target)
    except RuntimeError as exc:
        raise ValueError("logits and targets batch dimensions cannot broadcast") from exc
    is_vector = work.ndim == 1
    if is_vector:
        work, target = work.unsqueeze(0), target.unsqueeze(0)
    if k == 0 or k == work.shape[1]:
        # Keep a differentiable zero without summing potentially large logits.
        losses = work[:, 0] * 0.0
    else:
        work = work - work.amax(dim=-1, keepdim=True)
        if not bool(torch.isfinite(work).all()):
            raise ValueError("The logit range exceeds the tensor arithmetic")
        dp = work.new_zeros((work.shape[0], 1))
        for i in range(work.shape[1]):
            take = dp + work[:, i:i + 1]
            interior = torch.logaddexp(dp[:, 1:], take[:, :-1])
            pieces = [dp[:, :1], interior]
            if dp.shape[1] <= k:
                pieces.append(take[:, -1:])
            dp = torch.cat(pieces, dim=-1)
        losses = dp[:, k] - (work * target).sum(dim=-1)
    if reduction == "mean":
        return losses.mean()
    if reduction == "sum":
        return losses.sum()
    return losses[0] if is_vector else losses
