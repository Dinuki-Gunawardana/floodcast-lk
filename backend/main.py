"""FastAPI backend for FloodCast LK 24-hour and 48-hour river flood-risk forecasting."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from datetime import date

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from backend.artifacts import FloodCastArtefacts, PROJECT_ROOT, load_artefacts
from backend.features import build_model_dataframe, compute_model_features
from backend.locations import RIVER_LOCATIONS
from backend.open_meteo import (
    FLOOD_API_URL,
    OpenMeteoDataError,
    OpenMeteoRetrievalError,
    WEATHER_ARCHIVE_URL,
    fetch_river_window,
)
from backend.schemas import (
    AutoPredictionRequest,
    AutoPredictionResponse,
    Coordinates,
    DataAvailabilityInfo,
    DateRangeInfo,
    HorizonPrediction,
    PredictionRequest,
    PredictionResponse,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.artefacts = load_artefacts()
    yield


app = FastAPI(
    title="FloodCast LK API",
    description="Explainable 24–48 Hour River Flood-Risk Forecasting for Sri Lanka",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


def _get_artefacts() -> FloodCastArtefacts:
    artefacts: FloodCastArtefacts | None = getattr(app.state, "artefacts", None)
    if artefacts is None:
        artefacts = load_artefacts()
        app.state.artefacts = artefacts
    return artefacts


@app.get("/api/health")
def health_check() -> dict[str, Any]:
    artefacts = _get_artefacts()
    return {
        "status": "ok",
        "models_loaded": ["24-hour", "48-hour"],
        "supported_rivers": len(artefacts.supported_rivers),
    }


@app.get("/api/metadata")
def get_metadata() -> dict[str, Any]:
    artefacts = _get_artefacts()
    return {
        "project": artefacts.metadata.get("project", "FloodCast LK"),
        "supported_rivers": artefacts.supported_rivers,
        "river_high_flow_thresholds": artefacts.river_high_flow_thresholds,
        "prediction_thresholds": artefacts.prediction_thresholds,
        "model_input_columns": artefacts.model_input_columns,
        "numerical_features": artefacts.numerical_features,
        "training_strategy": artefacts.metadata.get("training_strategy"),
        "test_strategy": artefacts.metadata.get("test_strategy"),
        "explainability": artefacts.metadata.get("explainability"),
        "discharge_source_note": artefacts.metadata.get("discharge_source_note"),
        "intended_use_note": artefacts.metadata.get("intended_use_note"),
        "final_test_metrics": artefacts.final_test_metrics,
        "per_river_test_results": artefacts.per_river_test_results,
        "shap_importance_24h": artefacts.shap_importance_24h,
        "shap_importance_48h": artefacts.shap_importance_48h,
        "river_locations": {
            name: {
                "river_coordinates": {
                    "latitude": cfg.river_point.latitude,
                    "longitude": cfg.river_point.longitude,
                },
                "weather_proxy_city": cfg.weather_proxy.name,
                "weather_coordinates": {
                    "latitude": cfg.weather_proxy.latitude,
                    "longitude": cfg.weather_proxy.longitude,
                },
            }
            for name, cfg in RIVER_LOCATIONS.items()
        },
    }


def _evaluate_models(
    artefacts: FloodCastArtefacts,
    *,
    river: str,
    observation_date: date,
    discharge_m3s: float,
    features: dict[str, float | str],
) -> dict[str, Any]:
    df = build_model_dataframe(features, artefacts.model_input_columns)

    prob_24h = float(artefacts.model_24h.predict_proba(df)[0][1])
    prob_48h = float(artefacts.model_48h.predict_proba(df)[0][1])

    thresh_24h = artefacts.prediction_thresholds["24-hour"]
    thresh_48h = artefacts.prediction_thresholds["48-hour"]

    pred_24h = prob_24h >= thresh_24h
    pred_48h = prob_48h >= thresh_48h

    river_threshold = artefacts.river_high_flow_thresholds[river]

    return {
        "river": river,
        "observation_date": observation_date,
        "day_of_year": observation_date.timetuple().tm_yday,
        "current_discharge_m3s": discharge_m3s,
        "river_high_flow_threshold_m3s": river_threshold,
        "current_exceeds_high_flow_threshold": discharge_m3s >= river_threshold,
        "predictions": {
            "24-hour": HorizonPrediction(
                horizon="24-hour",
                probability=prob_24h,
                probability_threshold=thresh_24h,
                high_flow_predicted=pred_24h,
                risk_label="High-Flow Risk" if pred_24h else "Normal Flow",
            ),
            "48-hour": HorizonPrediction(
                horizon="48-hour",
                probability=prob_48h,
                probability_threshold=thresh_48h,
                high_flow_predicted=pred_48h,
                risk_label="High-Flow Risk" if pred_48h else "Normal Flow",
            ),
        },
        "engineered_features": features,
    }


@app.post("/api/predict", response_model=PredictionResponse)
def predict(request: PredictionRequest) -> PredictionResponse:
    artefacts = _get_artefacts()

    if request.river not in artefacts.river_high_flow_thresholds:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported river '{request.river}'. "
                f"Supported rivers: {', '.join(artefacts.supported_rivers)}"
            ),
        )

    features = compute_model_features(
        river=request.river,
        observation_date=request.observation_date,
        temp_max_c=request.temp_max_c,
        temp_min_c=request.temp_min_c,
        precipitation_mm=request.precipitation_mm,
        wind_speed_max_kmh=request.wind_speed_max_kmh,
        humidity_mean_pct=request.humidity_mean_pct,
        discharge_m3s=request.discharge_m3s,
        precipitation_history=request.precipitation_history,
        discharge_history=request.discharge_history,
    )

    result = _evaluate_models(
        artefacts,
        river=request.river,
        observation_date=request.observation_date,
        discharge_m3s=request.discharge_m3s,
        features=features,
    )
    return PredictionResponse(**result)


@app.post("/api/predict/auto", response_model=AutoPredictionResponse)
async def predict_auto(request: AutoPredictionRequest) -> AutoPredictionResponse:
    artefacts = _get_artefacts()

    if request.river not in RIVER_LOCATIONS or request.river not in artefacts.river_high_flow_thresholds:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Unsupported river '{request.river}'. "
                f"Supported rivers: {', '.join(artefacts.supported_rivers)}"
            ),
        )

    location = RIVER_LOCATIONS[request.river]
    try:
        window = await fetch_river_window(location)
    except OpenMeteoRetrievalError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"{exc} You can switch to Manual Input mode as a fallback.",
        ) from exc
    except OpenMeteoDataError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"{exc} You can switch to Manual Input mode as a fallback.",
        ) from exc

    cw = window.current_weather
    features = compute_model_features(
        river=request.river,
        observation_date=window.observation_date,
        temp_max_c=cw.temp_max_c,
        temp_min_c=cw.temp_min_c,
        precipitation_mm=cw.precipitation_mm,
        wind_speed_max_kmh=cw.wind_speed_max_kmh,
        humidity_mean_pct=cw.humidity_mean_pct,
        discharge_m3s=window.current_discharge_m3s,
        precipitation_history=window.precipitation_history,
        discharge_history=window.discharge_history,
    )

    result = _evaluate_models(
        artefacts,
        river=request.river,
        observation_date=window.observation_date,
        discharge_m3s=window.current_discharge_m3s,
        features=features,
    )

    glofas_note = artefacts.metadata.get(
        "discharge_source_note",
        "GloFAS discharge is modelled data, not direct gauge observations.",
    )

    return AutoPredictionResponse(
        **result,
        weather_proxy_city=location.weather_proxy.name,
        river_coordinates=Coordinates(
            latitude=location.river_point.latitude,
            longitude=location.river_point.longitude,
        ),
        weather_coordinates=Coordinates(
            latitude=location.weather_proxy.latitude,
            longitude=location.weather_proxy.longitude,
        ),
        weather_data_source=f"Open-Meteo Historical Weather API ({WEATHER_ARCHIVE_URL}, timezone=Asia/Colombo)",
        discharge_data_source=f"Open-Meteo Flood API / GloFAS ({FLOOD_API_URL}, timezone=GMT)",
        retrieved_date_range=DateRangeInfo(
            start_date=window.window_start_date,
            end_date=window.window_end_date,
        ),
        data_availability=DataAvailabilityInfo(
            reference_today=window.reference_today,
            data_lag_days=window.data_lag_days,
            weather_days_available=window.weather_days_available,
            discharge_days_available=window.discharge_days_available,
        ),
        glofas_source_note=glofas_note,
        retrieved_raw_inputs={
            "temp_max_c": cw.temp_max_c,
            "temp_min_c": cw.temp_min_c,
            "precipitation_mm": cw.precipitation_mm,
            "wind_speed_max_kmh": cw.wind_speed_max_kmh,
            "humidity_mean_pct": cw.humidity_mean_pct,
            "discharge_m3s": window.current_discharge_m3s,
            "precipitation_history": window.precipitation_history,
            "discharge_history": window.discharge_history,
        },
    )


FRONTEND_DIR: Path = PROJECT_ROOT / "frontend"
if FRONTEND_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(FRONTEND_DIR)), name="static")

    @app.get("/", include_in_schema=False)
    def serve_frontend() -> FileResponse:
        return FileResponse(str(FRONTEND_DIR / "index.html"))
