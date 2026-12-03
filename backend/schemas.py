"""Pydantic request and response schemas for FloodCast LK API."""

from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator


class PredictionRequest(BaseModel):
    """Manual weather, discharge, and 6-day history input from the user."""

    river: str = Field(..., description="One of the eight supported Sri Lankan rivers.")
    observation_date: date = Field(..., description="Observation date (YYYY-MM-DD) for day-of-year seasonality.")

    temp_max_c: float = Field(..., ge=-10.0, le=55.0, description="Current-day max temperature (°C).")
    temp_min_c: float = Field(..., ge=-10.0, le=50.0, description="Current-day min temperature (°C).")
    precipitation_mm: float = Field(..., ge=0.0, le=1000.0, description="Current-day precipitation (mm).")
    wind_speed_max_kmh: float = Field(..., ge=0.0, le=300.0, description="Current-day max wind speed (km/h).")
    humidity_mean_pct: float = Field(..., ge=0.0, le=100.0, description="Current-day mean relative humidity (%).")
    discharge_m3s: float = Field(..., ge=0.0, le=50000.0, description="Current-day river discharge (m³/s).")

    precipitation_history: list[float] = Field(
        ...,
        min_length=6,
        max_length=6,
        description="Previous 6 days of precipitation (mm) ordered [t-1, t-2, t-3, t-4, t-5, t-6].",
    )
    discharge_history: list[float] = Field(
        ...,
        min_length=6,
        max_length=6,
        description="Previous 6 days of river discharge (m³/s) ordered [t-1, t-2, t-3, t-4, t-5, t-6].",
    )

    @field_validator("precipitation_history", "discharge_history")
    @classmethod
    def check_non_negative_history(cls, values: list[float]) -> list[float]:
        if any(v < 0.0 for v in values):
            raise ValueError("Historical rainfall and discharge values must be non-negative.")
        return values

    @model_validator(mode="after")
    def check_temp_bounds(self) -> "PredictionRequest":
        if self.temp_min_c > self.temp_max_c:
            raise ValueError("temp_min_c cannot exceed temp_max_c.")
        return self


class HorizonPrediction(BaseModel):
    """Prediction output for a single forecast horizon."""

    horizon: Literal["24-hour", "48-hour"]
    probability: float
    probability_threshold: float
    high_flow_predicted: bool
    risk_label: Literal["High-Flow Risk", "Normal Flow"]


class PredictionResponse(BaseModel):
    """Full prediction response including engineered features and river threshold context."""

    river: str
    observation_date: date
    day_of_year: int
    current_discharge_m3s: float
    river_high_flow_threshold_m3s: float
    current_exceeds_high_flow_threshold: bool
    predictions: dict[Literal["24-hour", "48-hour"], HorizonPrediction]
    engineered_features: dict[str, float | str]


class AutoPredictionRequest(BaseModel):
    """Automatic API prediction request requiring only the supported river name."""

    river: str = Field(..., description="One of the eight supported Sri Lankan rivers.")


class Coordinates(BaseModel):
    latitude: float
    longitude: float


class DateRangeInfo(BaseModel):
    start_date: date
    end_date: date


class DataAvailabilityInfo(BaseModel):
    reference_today: date
    data_lag_days: int
    weather_days_available: int
    discharge_days_available: int


class AutoPredictionResponse(PredictionResponse):
    """Prediction response enriched with Open-Meteo source, proxy, and date-alignment metadata."""

    weather_proxy_city: str
    river_coordinates: Coordinates
    weather_coordinates: Coordinates
    weather_data_source: str
    discharge_data_source: str
    retrieved_date_range: DateRangeInfo
    data_availability: DataAvailabilityInfo
    glofas_source_note: str
    retrieved_raw_inputs: dict[str, float | list[float]]
