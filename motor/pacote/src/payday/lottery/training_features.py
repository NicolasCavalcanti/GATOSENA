"""Chronological 6/60 learning inputs from the supplied data workbook.

Contemporaneous venue and retrospective ERA5 fields are deliberately absent.
Calendar/lunar features are conditional on knowing the announced draw date;
the historical announcements themselves are not archived in this dataset.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime
import hashlib
from pathlib import Path
import numpy as np
import openpyxl

EXOG_NAMES = ["weekday_sin", "weekday_cos", "annual_sin", "annual_cos",
              "lunar_phase_sin", "lunar_phase_cos", "lunar_illumination_centered",
              "lunar_distance_centered", "lunar_age_centered", "calendar_log_gap"]


@dataclass
class TrainingData:
    contests: np.ndarray
    dates: list[str]
    targets: np.ndarray
    exogenous: np.ndarray
    source_path: str
    source_sha256: str


def exogenous_row(day, phase, illumination, distance, age, previous_date=None):
    day = date.fromisoformat(day) if isinstance(day, str) else day
    year_start = date(day.year, 1, 1)
    year_length = (date(day.year + 1, 1, 1) - year_start).days
    annual = (day - year_start).days / year_length
    weekday = day.weekday() / 7
    gap = (day - previous_date).days if previous_date is not None else 0
    return np.array([np.sin(2*np.pi*weekday), np.cos(2*np.pi*weekday),
                     np.sin(2*np.pi*annual), np.cos(2*np.pi*annual),
                     np.sin(2*np.pi*phase), np.cos(2*np.pi*phase),
                     2*illumination-1, (distance-384400)/30000,
                     age/29.53059-.5, np.log1p(gap)/np.log(8)], dtype=float)


def load_training_workbook(path):
    path = Path(path)
    workbook = openpyxl.load_workbook(path, read_only=True, data_only=True)
    try:
        sheet = workbook["Base"]
        header = next(sheet.iter_rows(min_row=6, max_row=6, values_only=True))
        columns = {name: i for i, name in enumerate(header) if name is not None}
        required = ["Concurso", "Data", *[f"Dezena {i}" for i in range(1, 7)],
                    "Fração do ciclo", "Lua iluminada", "Distância lunar (km)", "Idade lunar (dias)"]
        if set(required) - set(columns):
            raise ValueError("Missing workbook fields: " + repr(set(required) - set(columns)))
        records = []
        for row in sheet.iter_rows(min_row=7, values_only=True):
            if row[columns["Concurso"]] is None:
                continue
            contest = row[columns["Concurso"]]
            if isinstance(contest, bool) or int(contest) != contest:
                raise ValueError("Contest must be an integer")
            day = row[columns["Data"]]
            if isinstance(day, datetime):
                day = day.date()
            if not isinstance(day, date):
                raise ValueError("Draw date must be a native Excel date")
            numbers = [row[columns[f"Dezena {i}"]] for i in range(1, 7)]
            if any(isinstance(v, bool) or not isinstance(v, (int, float)) or int(v) != v or not 1 <= v <= 60 for v in numbers) or len(set(numbers)) != 6:
                raise ValueError(f"Invalid 6/60 outcome at {contest}")
            lunar = [float(row[columns[k]]) for k in ["Fração do ciclo", "Lua iluminada", "Distância lunar (km)", "Idade lunar (dias)"]]
            if not np.isfinite(lunar).all() or not 0 <= lunar[0] < 1 or not 0 <= lunar[1] <= 1:
                raise ValueError("Invalid deterministic lunar features")
            records.append((int(contest), day, numbers, lunar))
    finally:
        workbook.close()
    records.sort(key=lambda r: r[0])
    contests = np.array([r[0] for r in records], dtype=int)
    if not np.array_equal(contests, np.arange(1, len(contests)+1)):
        raise ValueError("This experiment requires the contiguous numbered history from contest 1")
    if any(b[1] < a[1] for a, b in zip(records, records[1:])):
        raise ValueError("Contest order disagrees with chronological dates")
    targets = np.zeros((len(records), 60), dtype=float)
    exog = []
    previous = None
    for i, (_, day, numbers, lunar) in enumerate(records):
        targets[i, np.asarray(numbers, dtype=int)-1] = 1
        exog.append(exogenous_row(day, *lunar, previous_date=previous))
        previous = day
    return TrainingData(contests, [r[1].isoformat() for r in records], targets,
                        np.array(exog), str(path), hashlib.sha256(path.read_bytes()).hexdigest())


def causal_history_features(targets, exogenous):
    """Feature row t accesses targets[:t], never the current/future outcome."""
    y, exog = np.asarray(targets, float), np.asarray(exogenous, float)
    if y.ndim != 2 or y.shape[1] != 60 or exog.shape != (len(y), len(EXOG_NAMES)):
        raise ValueError("Expected targets(n,60), exogenous(n,10)")
    used = y[:-1]  # The last target is never needed to issue the last forecast.
    if not np.isfinite(used).all() or not np.all((used == 0) | (used == 1)) or not np.all(used.sum(axis=1) == 6):
        raise ValueError("Targets must be 6/60 binary vectors")
    prefixes = np.vstack([np.zeros(60), np.cumsum(used, axis=0)])
    past = np.vstack([np.full(60, .1), y[:-1]])
    parts = [(past - .1)/.3]
    for window in (5, 20, 100):
        t = np.arange(len(y))
        start = np.maximum(0, t-window)
        count = (t-start)[:, None]
        frequencies = np.divide(prefixes[t]-prefixes[start], count,
                                out=np.full_like(y, .1), where=count != 0)
        parts.append((frequencies-.1)/.3)
    last_seen = np.full(60, -1, dtype=int)
    gaps = np.zeros_like(y)
    for t in range(len(y)):
        gaps[t] = np.minimum(t-last_seen, 100)/100
        if t < len(y)-1:
            last_seen[y[t] == 1] = t
    parts.extend([gaps, exog])
    features = np.concatenate(parts, axis=1)
    if not np.isfinite(features).all():
        raise ValueError("Nonfinite features")
    return features


def feature_manifest():
    names = []
    for prefix in ("previous_draw", "frequency_past_5", "frequency_past_20", "frequency_past_100", "gap_since_previous_occurrence"):
        names.extend(f"{prefix}_{i:02d}" for i in range(1, 61))
    names.extend(EXOG_NAMES)
    return {"names": names, "count": len(names), "outcome_input_cutoff": "strictly before target contest",
            "excluded": ["current draw numbers", "current extraction order", "current venue", "current municipality", "all retrospective ERA5 variables", "undocumented physical variables"],
            "date_assumption": "Official event date is assumed announced before the event; original announcements unavailable",
            "lunar_reference": "12:00 America/Sao_Paulo, deterministic date convention, not actual draw time"}
