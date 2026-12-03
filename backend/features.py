"""Exact feature-engineering reproduction from Notebook 4 for FloodCast LK."""

from __future__ import annotations

import math
from datetime import date
from typing import Sequence

import pandas as pd


def compute_model_features(
    *,
    river: str,
    observation_date: date,
    temp_max_c: float,
    temp_min_c: float,
    precipitation_mm: float,
    wind_speed_max_kmh: float,
    humidity_mean_pct: float,
    discharge_m3s: float,
    precipitation_history: Sequence[float],
    discharge_history: Sequence[float],
) -> dict[str, float | str]:
    """Compute the exact 18 numerical features and categorical river input.

    History sequences must be ordered [t-1, t-2, t-3, t-4, t-5, t-6].
    """
    if len(precipitation_history) != 6:
        raise ValueError("precipitation_history must contain exactly 6 values (t-1 through t-6).")
    if len(discharge_history) != 6:
        raise ValueError("discharge_history must contain exactly 6 values (t-1 through t-6).")

    p_t1, p_t2, p_t3 = (
        float(precipitation_history[0]),
        float(precipitation_history[1]),
        float(precipitation_history[2]),
    )
    q_t1, q_t2 = float(discharge_history[0]), float(discharge_history[1])

    p_now = float(precipitation_mm)
    q_now = float(discharge_m3s)

    rainfall_lag_1d = p_t1
    rainfall_lag_2d = p_t2
    rainfall_lag_3d = p_t3
    rainfall_3d_sum = p_now + p_t1 + p_t2
    rainfall_7d_sum = p_now + sum(float(v) for v in precipitation_history)

    discharge_lag_1d = q_t1
    discharge_lag_2d = q_t2
    discharge_change_1d = q_now - q_t1
    discharge_3d_mean = (q_now + q_t1 + q_t2) / 3.0
    discharge_7d_mean = (q_now + sum(float(v) for v in discharge_history)) / 7.0

    day_of_year = observation_date.timetuple().tm_yday
    angle = 2.0 * math.pi * (day_of_year - 1) / 365.25
    day_sin = math.sin(angle)
    day_cos = math.cos(angle)

    return {
        "temp_max_c": float(temp_max_c),
        "temp_min_c": float(temp_min_c),
        "precipitation_mm": p_now,
        "wind_speed_max_kmh": float(wind_speed_max_kmh),
        "humidity_mean_pct": float(humidity_mean_pct),
        "rainfall_lag_1d": rainfall_lag_1d,
        "rainfall_lag_2d": rainfall_lag_2d,
        "rainfall_lag_3d": rainfall_lag_3d,
        "rainfall_3d_sum": rainfall_3d_sum,
        "rainfall_7d_sum": rainfall_7d_sum,
        "discharge_m3s": q_now,
        "discharge_lag_1d": discharge_lag_1d,
        "discharge_lag_2d": discharge_lag_2d,
        "discharge_change_1d": discharge_change_1d,
        "discharge_3d_mean": discharge_3d_mean,
        "discharge_7d_mean": discharge_7d_mean,
        "day_sin": day_sin,
        "day_cos": day_cos,
        "river": river,
    }


def build_model_dataframe(
    features: dict[str, float | str],
    model_input_columns: Sequence[str],
) -> pd.DataFrame:
    """Build a single-row DataFrame with columns ordered to match model_input_columns."""
    row = {col: features[col] for col in model_input_columns}
    return pd.DataFrame([row], columns=list(model_input_columns))
