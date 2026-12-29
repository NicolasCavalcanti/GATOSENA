"""Strict, network-free ingestion of a complete chronological result history."""
from __future__ import annotations

import csv
from dataclasses import dataclass
from datetime import date
import hashlib
from pathlib import Path

import numpy as np


def civil_date(value: str) -> str:
    if not isinstance(value, str):
        raise TypeError("Use a civil date string in YYYY-MM-DD format")
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Use canonical YYYY-MM-DD format")
    return value


def _csv_integer(value: str, label: str) -> int:
    if not isinstance(value, str) or not value.isascii() or not value.isdigit():
        raise ValueError(f"{label} must contain decimal integer digits")
    return int(value)


@dataclass(frozen=True)
class History:
    contests: np.ndarray
    dates: tuple[str, ...]
    targets: np.ndarray
    source_sha256: str

    @property
    def last_contest(self) -> int:
        return int(self.contests[-1])

    @property
    def last_date(self) -> str:
        return self.dates[-1]


def load_history(path) -> History:
    """Read exactly contest,date,n1..n6; reject gaps, duplicates and bad draws.

    Rows must begin at contest 1. Dates may repeat but cannot run backwards.
    Array rows represent actual observations, never fabricated placeholders.
    """
    path = Path(path)
    fields = ["contest", "date", "n1", "n2", "n3", "n4", "n5", "n6"]
    dates, numbers, contests = [], [], []
    with path.open(encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames != fields:
            raise ValueError("CSV header must be exactly: " + ",".join(fields))
        for row_number, row in enumerate(reader, 1):
            if None in row or any(value is None for value in row.values()):
                raise ValueError(f"Malformed CSV row for contest {row_number}")
            contest = _csv_integer(row["contest"], "contest")
            if contest != row_number:
                raise ValueError(f"Expected contest {row_number}, received {contest}; history must be complete")
            day = civil_date(row["date"])
            if dates and day < dates[-1]:
                raise ValueError("History dates must be chronological")
            ns = [_csv_integer(row[f"n{i}"], f"n{i}") for i in range(1, 7)]
            if len(set(ns)) != 6 or min(ns) < 1 or max(ns) > 60:
                raise ValueError(f"Contest {contest} must contain six distinct numbers in 1..60")
            dates.append(day)
            contests.append(contest)
            numbers.append(ns)
    if not contests:
        raise ValueError("History cannot be empty")
    y = np.zeros((len(contests), 60), dtype=np.float64)
    y[np.arange(len(contests))[:, None], np.asarray(numbers) - 1] = 1
    ids = np.asarray(contests, dtype=np.int64)
    ids.setflags(write=False)
    y.setflags(write=False)
    return History(ids, tuple(dates), y, hashlib.sha256(path.read_bytes()).hexdigest())


def assert_snapshot_history(snapshot_directory, history: History) -> None:
    """Forbid combining an ensemble snapshot with a different Ridge history."""
    with np.load(Path(snapshot_directory) / "observed_history.npz", allow_pickle=False) as saved:
        same = (
            np.array_equal(saved["contests"], history.contests)
            and np.array_equal(saved["targets"], history.targets)
            and tuple(str(x) for x in saved["dates"]) == history.dates
        )
    if not same:
        raise ValueError("Ensemble snapshot and CSV contain different histories; refit to the same complete history")
