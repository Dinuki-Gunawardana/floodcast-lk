"""Open-Meteo Historical Weather & Flood API client with strict date alignment and validation."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any
from zoneinfo import ZoneInfo

import httpx

from backend.locations import RiverLocationConfig

WEATHER_ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
FLOOD_API_URL = "https://flood-api.open-meteo.com/v1/flood"

WEATHER_DAILY_VARS = (
    "temperature_2m_max",
    "temperature_2m_min",
    "precipitation_sum",
    "wind_speed_10m_max",
    "relative_humidity_2m_mean",
)
FLOOD_DAILY_VAR = "river_discharge"

COLOMBO_TZ = ZoneInfo("Asia/Colombo")
LOOKBACK_DAYS = 21


class OpenMeteoRetrievalError(Exception):
    """Raised when upstream Open-Meteo APIs fail or time out."""


class OpenMeteoDataError(Exception):
    """Raised when retrieved weather/discharge data is incomplete, invalid, or non-consecutive."""


@dataclass(frozen=True)
class DailyWeatherRecord:
    obs_date: date
    temp_max_c: float
    temp_min_c: float
    precipitation_mm: float
    wind_speed_max_kmh: float
    humidity_mean_pct: float


@dataclass(frozen=True)
class RetrievedRiverWindow:
    observation_date: date
    window_start_date: date
    window_end_date: date
    reference_today: date
    data_lag_days: int
    current_weather: DailyWeatherRecord
    current_discharge_m3s: float
    precipitation_history: list[float]  # [t-1, t-2, t-3, t-4, t-5, t-6]
    discharge_history: list[float]      # [t-1, t-2, t-3, t-4, t-5, t-6]
    weather_days_available: int
    discharge_days_available: int


def _is_valid_number(value: Any) -> bool:
    if value is None or isinstance(value, bool):
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def parse_weather_daily(
    payload: dict[str, Any],
    *,
    reference_today: date,
) -> dict[date, DailyWeatherRecord]:
    """Parse and validate daily weather records up to reference_today (no future dates)."""
    daily = payload.get("daily")
    if not isinstance(daily, dict):
        raise OpenMeteoDataError("Weather API response is missing the 'daily' object.")

    times = daily.get("time")
    if not isinstance(times, list) or not times:
        raise OpenMeteoDataError("Weather API response contains no daily timestamps.")

    arrays: dict[str, list[Any]] = {}
    for var in WEATHER_DAILY_VARS:
        arr = daily.get(var)
        if not isinstance(arr, list) or len(arr) != len(times):
            raise OpenMeteoDataError(f"Weather API response has missing or misaligned '{var}' series.")
        arrays[var] = arr

    records: dict[date, DailyWeatherRecord] = {}
    for idx, raw_date in enumerate(times):
        try:
            d = date.fromisoformat(str(raw_date))
        except ValueError as exc:
            raise OpenMeteoDataError(f"Invalid weather date format: {raw_date!r}") from exc

        if d > reference_today:
            # Never allow future observations into model inputs.
            continue

        tmax = arrays["temperature_2m_max"][idx]
        tmin = arrays["temperature_2m_min"][idx]
        precip = arrays["precipitation_sum"][idx]
        wind = arrays["wind_speed_10m_max"][idx]
        hum = arrays["relative_humidity_2m_mean"][idx]

        if not all(_is_valid_number(v) for v in (tmax, tmin, precip, wind, hum)):
            continue

        tmax_f, tmin_f, precip_f, wind_f, hum_f = (
            float(tmax),
            float(tmin),
            float(precip),
            float(wind),
            float(hum),
        )
        if precip_f < 0.0 or wind_f < 0.0 or not (0.0 <= hum_f <= 100.0) or tmin_f > tmax_f:
            continue

        records[d] = DailyWeatherRecord(
            obs_date=d,
            temp_max_c=tmax_f,
            temp_min_c=tmin_f,
            precipitation_mm=precip_f,
            wind_speed_max_kmh=wind_f,
            humidity_mean_pct=hum_f,
        )

    return records


def parse_flood_daily(
    payload: dict[str, Any],
    *,
    reference_today: date,
) -> dict[date, float]:
    """Parse and validate daily GloFAS river discharge records up to reference_today."""
    daily = payload.get("daily")
    if not isinstance(daily, dict):
        raise OpenMeteoDataError("Flood API response is missing the 'daily' object.")

    times = daily.get("time")
    discharges = daily.get(FLOOD_DAILY_VAR)
    if not isinstance(times, list) or not times:
        raise OpenMeteoDataError("Flood API response contains no daily timestamps.")
    if not isinstance(discharges, list) or len(discharges) != len(times):
        raise OpenMeteoDataError("Flood API response has missing or misaligned 'river_discharge' series.")

    records: dict[date, float] = {}
    for idx, raw_date in enumerate(times):
        try:
            d = date.fromisoformat(str(raw_date))
        except ValueError as exc:
            raise OpenMeteoDataError(f"Invalid flood date format: {raw_date!r}") from exc

        if d > reference_today:
            # Never allow future discharge values into model inputs.
            continue

        val = discharges[idx]
        if not _is_valid_number(val):
            continue
        val_f = float(val)
        if val_f < 0.0:
            continue
        records[d] = val_f

    return records


def align_and_validate_window(
    weather_payload: dict[str, Any],
    flood_payload: dict[str, Any],
    *,
    reference_today: date | None = None,
) -> RetrievedRiverWindow:
    """Find the latest common complete date t with 7 consecutive complete days (t-6..t)."""
    today = reference_today or datetime.now(COLOMBO_TZ).date()

    weather_by_date = parse_weather_daily(weather_payload, reference_today=today)
    discharge_by_date = parse_flood_daily(flood_payload, reference_today=today)

    if not weather_by_date:
        raise OpenMeteoDataError(
            "No complete non-future weather observations were available in the retrieved archive window."
        )
    if not discharge_by_date:
        raise OpenMeteoDataError(
            "No complete non-future river discharge observations were available in the retrieved Flood API window."
        )

    common_dates = sorted(set(weather_by_date.keys()) & set(discharge_by_date.keys()), reverse=True)
    if not common_dates:
        raise OpenMeteoDataError(
            "Weather and river discharge APIs returned no overlapping complete observation dates."
        )

    common_set = set(common_dates)
    selected_t: date | None = None
    for candidate_t in common_dates:
        required_days = [candidate_t - timedelta(days=offset) for offset in range(7)]
        if all(d in common_set for d in required_days):
            selected_t = candidate_t
            break

    if selected_t is None:
        raise OpenMeteoDataError(
            "Could not find 7 consecutive complete overlapping days (t through t-6) "
            "between the Open-Meteo Weather Archive and Flood APIs."
        )

    precip_history = [
        weather_by_date[selected_t - timedelta(days=offset)].precipitation_mm
        for offset in range(1, 7)
    ]
    discharge_history = [
        discharge_by_date[selected_t - timedelta(days=offset)]
        for offset in range(1, 7)
    ]

    return RetrievedRiverWindow(
        observation_date=selected_t,
        window_start_date=selected_t - timedelta(days=6),
        window_end_date=selected_t,
        reference_today=today,
        data_lag_days=(today - selected_t).days,
        current_weather=weather_by_date[selected_t],
        current_discharge_m3s=discharge_by_date[selected_t],
        precipitation_history=precip_history,
        discharge_history=discharge_history,
        weather_days_available=len(weather_by_date),
        discharge_days_available=len(discharge_by_date),
    )


async def fetch_river_window(
    location: RiverLocationConfig,
    *,
    client: httpx.AsyncClient | None = None,
    reference_today: date | None = None,
    lookback_days: int = LOOKBACK_DAYS,
) -> RetrievedRiverWindow:
    """Fetch Open-Meteo Historical Weather and GloFAS Flood data and return validated 7-day window."""
    today = reference_today or datetime.now(COLOMBO_TZ).date()
    start_date = (today - timedelta(days=lookback_days)).isoformat()
    end_date = today.isoformat()

    weather_params = {
        "latitude": location.weather_proxy.latitude,
        "longitude": location.weather_proxy.longitude,
        "start_date": start_date,
        "end_date": end_date,
        "daily": ",".join(WEATHER_DAILY_VARS),
        "timezone": "Asia/Colombo",
        "wind_speed_unit": "kmh",
        "precipitation_unit": "mm",
    }
    flood_params = {
        "latitude": location.river_point.latitude,
        "longitude": location.river_point.longitude,
        "start_date": start_date,
        "end_date": end_date,
        "daily": FLOOD_DAILY_VAR,
        "timezone": "GMT",
    }

    owns_client = client is None
    if owns_client:
        client = httpx.AsyncClient(timeout=httpx.Timeout(12.0, connect=6.0))

    try:
        try:
            weather_resp = await client.get(WEATHER_ARCHIVE_URL, params=weather_params)
            weather_resp.raise_for_status()
            weather_payload = weather_resp.json()
        except httpx.TimeoutException as exc:
            raise OpenMeteoRetrievalError("Open-Meteo Historical Weather API request timed out.") from exc
        except httpx.HTTPError as exc:
            raise OpenMeteoRetrievalError(f"Open-Meteo Historical Weather API error: {exc}") from exc

        try:
            flood_resp = await client.get(FLOOD_API_URL, params=flood_params)
            flood_resp.raise_for_status()
            flood_payload = flood_resp.json()
        except httpx.TimeoutException as exc:
            raise OpenMeteoRetrievalError("Open-Meteo Flood API request timed out.") from exc
        except httpx.HTTPError as exc:
            raise OpenMeteoRetrievalError(f"Open-Meteo Flood API error: {exc}") from exc
    finally:
        if owns_client:
            await client.aclose()

    return align_and_validate_window(
        weather_payload,
        flood_payload,
        reference_today=today,
    )
