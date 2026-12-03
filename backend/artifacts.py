"""Loader for saved FloodCast LK models, thresholds, metadata, and evaluation artefacts."""

from __future__ import annotations

import csv
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import joblib

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ARTEFACTS_ROOT = PROJECT_ROOT / "FloodCast_LK_Website_Bundle" / "FloodCast_LK"


@dataclass(frozen=True)
class FloodCastArtefacts:
    """Container for all loaded models and supporting artefacts."""

    model_24h: Any
    model_48h: Any
    metadata: dict[str, Any]
    numerical_features: list[str]
    model_input_columns: list[str]
    prediction_thresholds: dict[str, float]
    river_high_flow_thresholds: dict[str, float]
    supported_rivers: list[str]
    final_test_metrics: list[dict[str, Any]]
    per_river_test_results: list[dict[str, Any]]
    shap_importance_24h: list[dict[str, Any]]
    shap_importance_48h: list[dict[str, Any]]


def _read_csv_rows(path: Path) -> list[dict[str, str]]:
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def load_artefacts(artefacts_root: Path = ARTEFACTS_ROOT) -> FloodCastArtefacts:
    """Load saved XGBoost pipelines and supporting CSV/JSON artefacts from disk."""
    models_dir = artefacts_root / "models"
    data_dir = artefacts_root / "data" / "processed"
    results_dir = artefacts_root / "results"
    shap_dir = results_dir / "explainability"

    with (models_dir / "model_metadata.json").open("r", encoding="utf-8") as handle:
        metadata = json.load(handle)

    with (data_dir / "floodcast_feature_columns.txt").open("r", encoding="utf-8") as handle:
        numerical_features = [line.strip() for line in handle if line.strip()]

    expected_num = metadata.get("numerical_features", [])
    if numerical_features != expected_num:
        raise ValueError(
            "Feature column mismatch between floodcast_feature_columns.txt and model_metadata.json"
        )

    model_input_columns = list(metadata["model_input_columns"])

    prediction_thresholds: dict[str, float] = {}
    for row in _read_csv_rows(models_dir / "prediction_thresholds.csv"):
        prediction_thresholds[row["forecast_horizon"].strip()] = float(row["probability_threshold"])

    river_high_flow_thresholds: dict[str, float] = {}
    for row in _read_csv_rows(models_dir / "river_high_flow_thresholds.csv"):
        river_high_flow_thresholds[row["river"].strip()] = float(row["high_flow_threshold"])

    supported_rivers = sorted(river_high_flow_thresholds.keys())

    final_test_metrics = [
        {
            "forecast_horizon": row["forecast_horizon"],
            "model": row["model"],
            "threshold": float(row["threshold"]),
            "precision": float(row["precision"]),
            "recall": float(row["recall"]),
            "f1_score": float(row["f1_score"]),
            "pr_auc": float(row["pr_auc"]),
            "true_negatives": int(row["true_negatives"]),
            "false_positives": int(row["false_positives"]),
            "false_negatives": int(row["false_negatives"]),
            "true_positives": int(row["true_positives"]),
        }
        for row in _read_csv_rows(results_dir / "final_test_metrics.csv")
    ]

    per_river_test_results = [
        {
            "river": row["River"],
            "horizon": row["Horizon"],
            "samples": int(row["Samples"]),
            "actual_positives": int(row["Actual Positives"]),
            "predicted_positives": int(row["Predicted Positives"]),
            "true_positives": int(row["True Positives"]),
            "false_positives": int(row["False Positives"]),
            "false_negatives": int(row["False Negatives"]),
            "precision": float(row["Precision"]),
            "recall": float(row["Recall"]),
            "f1": float(row["F1"]),
            "pr_auc": float(row["PR-AUC"]),
        }
        for row in _read_csv_rows(results_dir / "per_river_test_results.csv")
    ]

    def _load_shap(filename: str) -> list[dict[str, Any]]:
        return [
            {
                "feature": row["feature"],
                "mean_absolute_shap": float(row["mean_absolute_shap"]),
            }
            for row in _read_csv_rows(shap_dir / filename)
        ]

    model_24h = joblib.load(models_dir / metadata["models"]["24-hour"]["model_file"])
    model_48h = joblib.load(models_dir / metadata["models"]["48-hour"]["model_file"])

    return FloodCastArtefacts(
        model_24h=model_24h,
        model_48h=model_48h,
        metadata=metadata,
        numerical_features=numerical_features,
        model_input_columns=model_input_columns,
        prediction_thresholds=prediction_thresholds,
        river_high_flow_thresholds=river_high_flow_thresholds,
        supported_rivers=supported_rivers,
        final_test_metrics=final_test_metrics,
        per_river_test_results=per_river_test_results,
        shap_importance_24h=_load_shap("shap_importance_24h.csv"),
        shap_importance_48h=_load_shap("shap_importance_48h.csv"),
    )
