"""Auditable lunar calculations and historical external weather for lottery data.

Lunar values use an explicitly assumed reference of 12:00 in Brasilia's
historical IANA zone.  They are geocentric and do not claim to describe the
unknown actual draw instant.  Phase fraction is the directed difference in
the Moon's and Sun's geocentric ecliptic longitudes divided by 360 degrees;
it is NOT the illuminated fraction or linear elapsed lunation fraction.

Weather is ERA5 reanalysis supplied by Open-Meteo, in UTC.  Civil-day
aggregates are produced locally with ZoneInfo, preserving historical DST.
Temperature extrema are extrema of hourly samples, not continuously measured
daily extrema.  Precipitation stamped at t covers the preceding hour, so its
daily endpoints are (day start, day end], whereas instantaneous samples use
[day start, day end).  Incomplete variables yield None, never a partial daily
sum disguised as a complete measurement.  Reanalysis is retrospective and is
not eligible as information known before the event in predictive backtests.

Primary documentation:
https://rhodesmill.org/pyephem/quick.html
https://open-meteo.com/en/docs/historical-weather-api
https://aa.usno.navy.mil/data/api
"""

from __future__ import annotations

from datetime import date, datetime, time, timedelta, timezone
import hashlib
import json
import math
import os
from pathlib import Path
import tempfile
import time as time_module
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


UTC = timezone.utc
LUNAR_REFERENCE_ZONE = "America/Sao_Paulo"
AU_KM = 149_597_870.7
WEATHER_METHOD_VERSION = "era5-hourly-civil-day-v1"
HOURLY_VARIABLES = (
    "temperature_2m",
    "relative_humidity_2m",
    "surface_pressure",
    "precipitation",
    "wind_speed_10m",
)
EXPECTED_UNITS = {
    "temperature_2m": "°C",
    "relative_humidity_2m": "%",
    "surface_pressure": "hPa",
    "precipitation": "mm",
    "wind_speed_10m": "m/s",
}
PHASE_LABELS = (
    "nova",
    "crescente",
    "quarto_crescente",
    "gibosa_crescente",
    "cheia",
    "gibosa_minguante",
    "quarto_minguante",
    "minguante",
)


def _as_date(value: str | date) -> date:
    if isinstance(value, datetime):
        raise TypeError("Pass a civil date, not an implicit datetime")
    if isinstance(value, date):
        return value
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("Use a YYYY-MM-DD civil date")
    return parsed


def _iso_utc(value: datetime) -> str:
    return value.astimezone(UTC).isoformat().replace("+00:00", "Z")


def lunar_features(draw_date: str | date) -> dict[str, Any]:
    """Return geocentric lunar features at assumed 12:00 Brasilia time.

    Requires ``ephem==4.2.1`` (MIT).  ``phase_fraction`` is in [0, 1),
    illumination in [0, 1], age in days and distance in kilometres.  The eight
    labels are equal-width angular bins centred on 0, 45, ..., 315 degrees;
    a label such as ``nova`` describes a bin, not an exact phase instant.
    ``metadata_json`` is a dictionary for the storage layer to JSON-encode.
    """
    try:
        import ephem
    except ImportError as exc:
        raise ImportError("Lunar enrichment requires ephem: pip install ephem==4.2.1") from exc

    day = _as_date(draw_date)
    local = datetime.combine(day, time(12), ZoneInfo(LUNAR_REFERENCE_ZONE))
    instant = local.astimezone(UTC)
    ephem_date = ephem.Date(instant)
    moon, sun = ephem.Moon(ephem_date), ephem.Sun(ephem_date)
    # PyEphem documents Moon.hlon as lunar geocentric longitude, and Sun.hlon
    # as Earth's heliocentric longitude.  Add pi to the latter for the Sun.
    phase_radians = (float(moon.hlon) - float(sun.hlon) - math.pi) % math.tau
    fraction = phase_radians / math.tau
    illumination = float(moon.phase) / 100.0
    prior_new = ephem.previous_new_moon(ephem_date)
    next_new = ephem.next_new_moon(ephem_date)
    return {
        "reference_datetime_utc": _iso_utc(instant),
        "reference_datetime_local": local.isoformat(),
        "reference_timezone": LUNAR_REFERENCE_ZONE,
        "reference_time_basis": "brasilia_noon",
        "reference_time_assumed": True,
        "phase_fraction": fraction,
        "phase_angle_deg": math.degrees(phase_radians),
        "phase_label": PHASE_LABELS[int(math.floor(fraction * 8 + 0.5)) % 8],
        "illumination_fraction": illumination,
        "lunar_age_days": float(ephem_date - prior_new),
        "lunar_distance_km": float(moon.earth_distance) * AU_KM,
        "method_version": f"ephem-{ephem.__version__}/ecliptic-longitude-v1",
        "calculated_at_utc": _iso_utc(datetime.now(UTC)),
        "quality_flag": "date_only_noon_reference",
        "metadata_json": {
            "library": "ephem",
            "library_version": ephem.__version__,
            "library_license": "MIT",
            "source_url": "https://rhodesmill.org/pyephem/quick.html",
            "coordinate_frame": "geocentric",
            "reference_is_actual_draw_time": False,
            "phase_fraction_definition": "directed_geocentric_ecliptic_longitude_difference_over_360",
            "phase_label_definition": "eight_45_degree_bins_centered_on_primary_and_intermediate_phases",
            "previous_new_moon_utc": _iso_utc(prior_new.datetime().replace(tzinfo=UTC)),
            "next_new_moon_utc": _iso_utc(next_new.datetime().replace(tzinfo=UTC)),
            "reference_note": "12:00 Brasilia historical timezone; this is a calculation convention, not an observed draw time",
        },
    }


def _atomic_write(path: Path, raw: bytes) -> None:
    """Atomically finish a cache artifact within its destination directory."""
    path.parent.mkdir(parents=True, exist_ok=True)
    handle = tempfile.NamedTemporaryFile(prefix=f".{path.name}.", dir=path.parent, delete=False)
    temporary = Path(handle.name)
    try:
        with handle:
            handle.write(raw)
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)


def _fetch_bytes(url: str, timeout: float = 30.0) -> bytes:
    request = Request(url, headers={"Accept": "application/json", "User-Agent": "PayDayResearchLab/0.2"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=timeout) as response:
                return response.read()
        except HTTPError as exc:
            # Stop immediately on rate limits; a batch collector can checkpoint
            # and resume after the provider's cooldown instead of hammering it.
            if exc.code not in (500, 502, 503, 504) or attempt == 2:
                raise
            retry_after = exc.headers.get("Retry-After")
            wait = float(retry_after) if retry_after and retry_after.isdigit() else float(2**attempt)
            if wait > 10:
                raise RuntimeError(f"Weather source requested a retry after {wait:g}s; stop and resume later") from exc
            time_module.sleep(wait)
        except (URLError, TimeoutError):
            if attempt == 2:
                raise
            time_module.sleep(2**attempt)
    raise RuntimeError("Weather fetch failed")


def fetch_hourly_era5(
    latitude: float,
    longitude: float,
    start_date: str | date,
    end_date: str | date,
    cache_dir: str | Path,
    *,
    pad_days: int = 1,
    timeout: float = 30.0,
) -> dict[str, Any]:
    """Fetch/cache ERA5 hourly UTC payload plus ``_provenance`` metadata.

    Start/end are inclusive calendar dates of interest.  The default adds one
    UTC day on both sides to cover local civil days and final precipitation
    endpoints.  Dates sent to the API are recorded in provenance.  Raw source
    bytes and a JSON manifest are preserved and their SHA-256 is checked on
    cache reads.  This function never purchases access or silently switches
    weather models.  Callers should cache by municipality/range and respect
    Open-Meteo free/noncommercial limits.
    """
    latitude, longitude = float(latitude), float(longitude)
    if not (math.isfinite(latitude) and -90 <= latitude <= 90):
        raise ValueError("latitude must be finite and in [-90, 90]")
    if not (math.isfinite(longitude) and -180 <= longitude <= 180):
        raise ValueError("longitude must be finite and in [-180, 180]")
    start, end = _as_date(start_date), _as_date(end_date)
    if end < start:
        raise ValueError("end_date precedes start_date")
    if type(pad_days) is not int or not 0 <= pad_days <= 2:
        raise ValueError("pad_days must be an integer between 0 and 2")
    api_start, api_end = start - timedelta(days=pad_days), end + timedelta(days=pad_days)
    query = {
        "latitude": format(latitude, ".7f"),
        "longitude": format(longitude, ".7f"),
        "start_date": api_start.isoformat(),
        "end_date": api_end.isoformat(),
        "hourly": ",".join(HOURLY_VARIABLES),
        "models": "era5",
        "timezone": "UTC",
        "timeformat": "unixtime",
        "temperature_unit": "celsius",
        "precipitation_unit": "mm",
        "wind_speed_unit": "ms",
    }
    url = "https://archive-api.open-meteo.com/v1/archive?" + urlencode(query)
    key = hashlib.sha256(url.encode("utf-8")).hexdigest()
    cache = Path(cache_dir)
    raw_path = cache / f"era5_{key}.json"
    manifest_path = cache / f"era5_{key}.manifest.json"
    cache_hit = raw_path.is_file() and manifest_path.is_file()
    if cache_hit:
        raw = raw_path.read_bytes()
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        if manifest.get("source_url") != url or manifest.get("raw_sha256") != hashlib.sha256(raw).hexdigest():
            raise ValueError(f"Weather cache provenance mismatch: {raw_path.name}")
    else:
        raw = _fetch_bytes(url, timeout)
        manifest = {
            "source_name": "Open-Meteo / Copernicus ERA5",
            "source_url": url,
            "documentation_url": "https://open-meteo.com/en/docs/historical-weather-api",
            "source_model": "era5",
            "observation_kind": "reanalysis",
            "retrieved_at_utc": _iso_utc(datetime.now(UTC)),
            "raw_sha256": hashlib.sha256(raw).hexdigest(),
            "latitude_requested": latitude,
            "longitude_requested": longitude,
            "requested_start_date": start.isoformat(),
            "requested_end_date": end.isoformat(),
            "api_start_date_utc": api_start.isoformat(),
            "api_end_date_utc": api_end.isoformat(),
            "padding_days": pad_days,
            "license": "CC BY 4.0; free API limited to permitted noncommercial use",
            "attribution": "Weather data by Open-Meteo, based on Copernicus ERA5 reanalysis",
            "availability_class": "retrospective",
            "eligible_for_predictive_backtest": False,
        }
    payload = json.loads(raw)
    _validate_payload(payload)
    if not cache_hit:
        _atomic_write(raw_path, raw)
        _atomic_write(manifest_path, (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))
    payload["_provenance"] = {
        **manifest,
        "raw_path": str(raw_path.resolve()),
        "manifest_path": str(manifest_path.resolve()),
        "cache_hit": cache_hit,
        "latitude_grid": payload.get("latitude"),
        "longitude_grid": payload.get("longitude"),
        "elevation_api_m": payload.get("elevation"),
        "units": payload["hourly_units"],
    }
    return payload


def _utc_timestamp(value: int | float | str) -> int:
    if isinstance(value, bool):
        raise ValueError("Boolean is not a timestamp")
    if isinstance(value, (int, float)):
        if not math.isfinite(value) or value != int(value):
            raise ValueError("Hourly timestamps must be whole seconds")
        return int(value)
    instant = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if instant.tzinfo is None:
        instant = instant.replace(tzinfo=UTC)
    return int(instant.timestamp())


def _validate_payload(payload: dict[str, Any]) -> None:
    if not isinstance(payload, dict) or payload.get("error"):
        raise ValueError(f"Invalid ERA5 response: {payload.get('reason', 'not an object') if isinstance(payload, dict) else 'not an object'}")
    if payload.get("utc_offset_seconds", 0) != 0 or payload.get("timezone", "GMT") not in ("GMT", "UTC", "Etc/UTC", "Etc/GMT"):
        raise ValueError("Weather payload must be UTC; do not use historical fixed-offset local output")
    hourly, units = payload.get("hourly"), payload.get("hourly_units")
    if not isinstance(hourly, dict) or not isinstance(units, dict) or "time" not in hourly:
        raise ValueError("Weather payload lacks hourly series or units")
    timestamps = [_utc_timestamp(t) for t in hourly["time"]]
    if any(b <= a for a, b in zip(timestamps, timestamps[1:])):
        raise ValueError("Weather timestamps must be unique and strictly increasing")
    for name, unit in EXPECTED_UNITS.items():
        if units.get(name) != unit:
            raise ValueError(f"Unexpected unit for {name}: {units.get(name)!r}; expected {unit!r}")
        if name not in hourly or len(hourly[name]) != len(timestamps):
            raise ValueError(f"Weather variable length mismatch: {name}")


def aggregates_for_local_day(
    data: dict[str, Any],
    local_date: str | date,
    timezone_name: str,
) -> dict[str, Any]:
    """Aggregate one historical civil day, with explicit 23/24/25-hour coverage.

    Input is the returned payload of :func:`fetch_hourly_era5`, or an equivalent
    documented Open-Meteo UTC response.  Mean/min/max use complete, equally
    spaced hourly samples.  Each incomplete variable yields None while valid
    counts remain available for audit.  Daily precipitation uses hours ending
    strictly after local midnight and up to the following midnight inclusive.
    """
    _validate_payload(data)
    day, zone = _as_date(local_date), ZoneInfo(timezone_name)
    start = datetime.combine(day, time.min, zone).astimezone(UTC)
    end = datetime.combine(day + timedelta(days=1), time.min, zone).astimezone(UTC)
    first, last = int(start.timestamp()), int(end.timestamp())
    if (last - first) % 3600:
        raise ValueError("This aggregation version requires whole-hour civil-day boundaries")
    expected = list(range(first, last, 3600))
    precipitation_expected = list(range(first + 3600, last + 1, 3600))
    hourly = data["hourly"]
    index = {_utc_timestamp(t): i for i, t in enumerate(hourly["time"])}
    valid_counts: dict[str, int] = {}

    def complete_values(name: str, endpoints: list[int]) -> list[float] | None:
        values = []
        for timestamp in endpoints:
            idx = index.get(timestamp)
            value = hourly[name][idx] if idx is not None else None
            if isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value):
                values.append(float(value))
        valid_counts[name] = len(values)
        return values if values and len(values) == len(endpoints) else None

    temperature = complete_values("temperature_2m", expected)
    humidity = complete_values("relative_humidity_2m", expected)
    pressure = complete_values("surface_pressure", expected)
    precipitation = complete_values("precipitation", precipitation_expected)
    wind = complete_values("wind_speed_10m", expected)
    def mean(values: list[float] | None) -> float | None:
        return math.fsum(values) / len(values) if values is not None else None
    actual = sum(t in index for t in expected)
    precipitation_actual = sum(t in index for t in precipitation_expected)
    complete = all(count == len(expected) for count in valid_counts.values())
    quality = "complete_hourly_reanalysis" if complete else ("partial_hourly_reanalysis" if any(valid_counts.values()) else "no_weather_data")
    provenance = data.get("_provenance", {})
    return {
        "method_version": WEATHER_METHOD_VERSION,
        "reference_date_iso": day.isoformat(),
        "timezone": timezone_name,
        "latitude": provenance.get("latitude_requested", data.get("latitude")),
        "longitude": provenance.get("longitude_requested", data.get("longitude")),
        "spatial_precision": "era5_grid_0.25_degree",
        "observation_kind": "reanalysis",
        "aggregation": "civil_day_from_hourly_samples",
        "temperature_mean_c": mean(temperature),
        "temperature_min_c": min(temperature) if temperature is not None else None,
        "temperature_max_c": max(temperature) if temperature is not None else None,
        "relative_humidity_mean_pct": mean(humidity),
        "surface_pressure_mean_hpa": mean(pressure),
        "precipitation_sum_mm": math.fsum(precipitation) if precipitation is not None else None,
        "wind_speed_mean_ms": mean(wind),
        "wind_speed_max_ms": max(wind) if wind is not None else None,
        "period_start_utc": _iso_utc(start),
        "period_end_utc": _iso_utc(end),
        "hourly_expected_count": len(expected),
        "hourly_actual_count": actual,
        "precipitation_expected_count": len(precipitation_expected),
        "precipitation_actual_count": precipitation_actual,
        "hourly_valid_counts_json": valid_counts,
        "available_at_utc": None,
        "availability_class": "retrospective",
        "eligible_for_predictive_backtest": False,
        "quality_flag": quality,
        "metadata_json": {
            "source_name": "Open-Meteo / Copernicus ERA5",
            "source_model": "era5",
            "source_url": provenance.get("source_url"),
            "raw_sha256": provenance.get("raw_sha256"),
            "retrieved_at_utc": provenance.get("retrieved_at_utc"),
            "grid_latitude": data.get("latitude"),
            "grid_longitude": data.get("longitude"),
            "api_elevation_m": data.get("elevation"),
            "elevation_note": "Elevation returned by Open-Meteo; default API terrain downscaling may differ from native grid elevation",
            "units": data["hourly_units"],
            "instantaneous_sample_interval": "[period_start_utc, period_end_utc)",
            "precipitation_endpoint_interval": "(period_start_utc, period_end_utc]",
            "precipitation_note": "Each hourly precipitation amount covers the preceding hour",
            "temperature_extrema_note": "Minimum and maximum of hourly samples; not continuous daily extrema",
            "incomplete_variable_policy": "return_null_for_aggregate; retain valid sample counts",
            "location_note": "Outdoor reanalysis grid; no claim about indoor draw-room conditions",
            "availability_note": "Retrospective reanalysis and full-day aggregates are not known before the draw",
        },
    }
