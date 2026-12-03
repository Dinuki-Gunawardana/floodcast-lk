"""Verified river coordinates and nearest-weather-proxy mapping for FloodCast LK."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class GeoPoint:
    name: str
    latitude: float
    longitude: float


@dataclass(frozen=True)
class RiverLocationConfig:
    river: str
    river_point: GeoPoint
    weather_proxy: GeoPoint


WEATHER_PROXIES: dict[str, GeoPoint] = {
    "Colombo": GeoPoint(name="Colombo", latitude=6.9271, longitude=79.8612),
    "Galle": GeoPoint(name="Galle", latitude=6.0535, longitude=80.2210),
    "Hambantota": GeoPoint(name="Hambantota", latitude=6.1241, longitude=81.1185),
    "Kalutara": GeoPoint(name="Kalutara", latitude=6.5854, longitude=79.9607),
    "Matara": GeoPoint(name="Matara", latitude=5.9549, longitude=80.5550),
    "Polonnaruwa": GeoPoint(name="Polonnaruwa", latitude=7.9403, longitude=81.0188),
    "Puttalam": GeoPoint(name="Puttalam", latitude=8.0362, longitude=79.8283),
}

RIVER_LOCATIONS: dict[str, RiverLocationConfig] = {
    "Deduru Oya": RiverLocationConfig(
        river="Deduru Oya",
        river_point=GeoPoint(name="Deduru Oya", latitude=7.625, longitude=79.775),
        weather_proxy=WEATHER_PROXIES["Puttalam"],
    ),
    "Gin Ganga": RiverLocationConfig(
        river="Gin Ganga",
        river_point=GeoPoint(name="Gin Ganga", latitude=6.075, longitude=80.125),
        weather_proxy=WEATHER_PROXIES["Galle"],
    ),
    "Kala Oya": RiverLocationConfig(
        river="Kala Oya",
        river_point=GeoPoint(name="Kala Oya", latitude=8.225, longitude=79.925),
        weather_proxy=WEATHER_PROXIES["Puttalam"],
    ),
    "Kalu Ganga": RiverLocationConfig(
        river="Kalu Ganga",
        river_point=GeoPoint(name="Kalu Ganga", latitude=6.575, longitude=79.975),
        weather_proxy=WEATHER_PROXIES["Kalutara"],
    ),
    "Kelani Ganga": RiverLocationConfig(
        river="Kelani Ganga",
        river_point=GeoPoint(name="Kelani Ganga", latitude=6.925, longitude=79.975),
        weather_proxy=WEATHER_PROXIES["Colombo"],
    ),
    "Mahaweli Ganga": RiverLocationConfig(
        river="Mahaweli Ganga",
        river_point=GeoPoint(name="Mahaweli Ganga", latitude=7.875, longitude=81.025),
        weather_proxy=WEATHER_PROXIES["Polonnaruwa"],
    ),
    "Nilwala Ganga": RiverLocationConfig(
        river="Nilwala Ganga",
        river_point=GeoPoint(name="Nilwala Ganga", latitude=5.925, longitude=80.525),
        weather_proxy=WEATHER_PROXIES["Matara"],
    ),
    "Walawe Ganga": RiverLocationConfig(
        river="Walawe Ganga",
        river_point=GeoPoint(name="Walawe Ganga", latitude=6.125, longitude=80.975),
        weather_proxy=WEATHER_PROXIES["Hambantota"],
    ),
}
