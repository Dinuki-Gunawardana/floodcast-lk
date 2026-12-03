# FloodCast LK

### Explainable 24–48 Hour River High-Flow Risk Forecasting for Sri Lanka

![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Backend-009688?logo=fastapi&logoColor=white)
![XGBoost](https://img.shields.io/badge/Model-XGBoost-EC6B2D)
![SHAP](https://img.shields.io/badge/Explainability-SHAP%20TreeExplainer-6E40C9)

---

## Project Overview

**FloodCast LK** is an explainable machine-learning-based prototype designed to estimate the risk of high river flow across eight selected Sri Lankan river locations over **24-hour** and **48-hour** prediction horizons.

The system combines historical/recent river discharge information and weather-related variables to generate probability-based high-flow risk predictions alongside supporting SHAP feature-importance explanations and an interactive geographical River Monitoring Map.

> **Important:** FloodCast LK is an **educational and research prototype**, not an official flood-warning or emergency-response system.

---

## Problem Statement

Monsoon-driven heavy rainfall in Sri Lanka can trigger rapid rises in river discharge across both wet-zone and dry-zone basins. While hydrological models and weather archives provide useful signals, short-term river high-flow risk is often difficult for non-specialists to interpret without transparent model explanations and clear distinction between modelled estimates and physical river-gauge measurements.

---

## Project Objectives

- Predict 24-hour and 48-hour river high-flow risk across eight Sri Lankan rivers using trained machine-learning pipelines.
- Support both **Automatic Forecast** (retrieving recent weather and GloFAS river discharge windows) and **Manual Forecast** (direct 7-day user input).
- Provide transparent **Explainable AI (SHAP)** insights showing which hydrological, rainfall, weather, and seasonal features drive each horizon's model.
- Present geographical and recent environmental context on an interactive map without conflating modelled estimates with official gauge warnings.

---

## Key Features

- **Dual-Horizon Risk Forecasting**: Simultaneous 24-hour and 48-hour high-flow probability predictions using serialized XGBoost pipelines.
- **Automatic & Manual Forecast Modes**:
  - *Automatic Mode*: Fetches the latest overlapping 7-day window from Open-Meteo Weather Archive and Open-Meteo Flood API (GloFAS).
  - *Manual Mode*: Accepts user-entered current-day and 6-day historical weather and discharge values.
- **Interactive Sri Lanka River Monitoring Map**: Built with Leaflet and OpenStreetMap, defaulting to Mahaweli Ganga, showing yesterday's modelled river discharge (GloFAS), yesterday's NASA GPM IMERG satellite-estimated rainfall (via ClimateSERV when available), and an optional NASA GIBS precipitation overlay.
- **Research & Explainability Dashboard**: Interactive SHAP feature-importance charts, held-out test-set metrics, confusion matrices, and per-river evaluation tables.
- **Dark & Light Themes**: Dark theme by default with a persistent Light Mode toggle while preserving natural geographical map colours.

---

## Supported River Locations

FloodCast LK supports eight Sri Lankan river locations (`backend/locations.py`):

| River | River Reference Coordinates | Weather Proxy City |
|---|---|---|
| **Deduru Oya** | `7.650°N, 80.150°E` | Kurunegala (`7.4863°N, 80.3623°E`) |
| **Gin Ganga** | `6.125°N, 80.225°E` | Galle (`6.0535°N, 80.2210°E`) |
| **Kala Oya** | `8.225°N, 80.275°E` | Anuradhapura (`8.3114°N, 80.4037°E`) |
| **Kalu Ganga** | `6.625°N, 80.175°E` | Ratnapura (`6.6828°N, 80.3992°E`) |
| **Kelani Ganga** | `6.975°N, 79.975°E` | Colombo (`6.9271°N, 79.8612°E`) |
| **Mahaweli Ganga** | `7.875°N, 81.025°E` | Polonnaruwa (`7.9403°N, 81.0188°E`) |
| **Nilwala Ganga** | `6.025°N, 80.525°E` | Matara (`5.9549°N, 80.5550°E`) |
| **Walawe Ganga** | `6.275°N, 80.925°E` | Hambantota (`6.1429°N, 81.1212°E`) |

> **Note:** The model reference coordinates represent **approximate river locations** used in the research model and should **not** be interpreted as verified physical river-gauge station locations.

---

## System Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│                        Browser (frontend/)                           │
│  index.html + styles.css + app.js + Leaflet 1.9.4                    │
│                                                                      │
│  • Forecast UI (Auto / Manual) ──► POST /api/predict/auto | /predict │
│  • Research & SHAP UI          ──► GET  /api/metadata                │
│  • River Monitoring Map        ──► OpenStreetMap, Open-Meteo Flood,  │
│                                    NASA GIBS WMTS, ClimateSERV IMERG │
└───────────────────────────────────┬──────────────────────────────────┘
                                    │ HTTP (127.0.0.1:8000)
                                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│                     FastAPI Backend (backend/)                       │
│  main.py • schemas.py • features.py • artifacts.py                   │
│  locations.py • open_meteo.py                                        │
│                                                                      │
│  • Computes 18 numerical features + river categorical column         │
│  • Runs serialized XGBoost pipelines (.joblib)                       │
│  • Returns probabilities, thresholds, and engineered features        │
└───────────────────────────────────┬──────────────────────────────────┘
                                    │
                                    ▼
┌──────────────────────────────────────────────────────────────────────┐
│        Model & Evaluation Bundle (FloodCast_LK_Website_Bundle/)      │
│  floodcast_xgboost_24h.joblib • floodcast_xgboost_48h.joblib         │
│  model_metadata.json • thresholds & SHAP/evaluation CSVs             │
└──────────────────────────────────────────────────────────────────────┘
```

---

## Machine Learning Models

During model development, **Logistic Regression**, **Random Forest**, and **XGBoost** were explored. The deployed backend serves the trained **XGBoost** pipelines (`scikit-learn==1.6.1` compatible `.joblib` artefacts) for both horizons:

- **24-hour model** (`floodcast_xgboost_24h.joblib`) — Decision threshold: **`0.71`**
- **48-hour model** (`floodcast_xgboost_48h.joblib`) — Decision threshold: **`0.62`**

Each prediction uses **18 engineered numerical features** (current weather, 1–3 day rainfall lags, 3-day/7-day rainfall sums, current discharge, 1–2 day discharge lags, 1-day discharge change, 3-day/7-day discharge means, and cyclical `day_sin` / `day_cos` seasonality) plus the categorical `river` column.

---

## Model Performance

Existing held-out chronological test-set results (`results/final_test_metrics.csv`):

| Metric | 24-hour model | 48-hour model |
|---|---:|---:|
| Precision | 92.72% | 88.10% |
| Recall | 95.76% | 93.84% |
| F1-score | 94.22% | 90.88% |
| PR-AUC | 0.9861 | 0.9745 |

*Confusion matrix counts from the same test evaluation:*
- **24-hour**: TP = `497`, FP = `39`, TN = `2458`, FN = `22`
- **48-hour**: TP = `518`, FP = `70`, TN = `2394`, FN = `34`

---

## Explainable AI (SHAP)

FloodCast LK uses **SHAP `TreeExplainer`** (`shap_importance_24h.csv` and `shap_importance_48h.csv`) to quantify global feature importance across the 24-hour and 48-hour XGBoost models. In the Research section of the web interface, users can switch between 24-hour, 48-hour, and side-by-side views and inspect all features grouped by theme (river flow, rainfall, weather, season, and river basin).

---

## Data Sources

- **Historical River Discharge & Weather (Model Development)**: Historical river discharge and weather proxy records used during model training and evaluation.
- **Open-Meteo Weather Archive** (`archive-api.open-meteo.com/v1/archive`): Provides recent daily temperature, precipitation, wind speed, and relative humidity for the eight weather proxy cities in Automatic Forecast mode.
- **Open-Meteo Flood API / GloFAS** (`flood-api.open-meteo.com/v1/flood`): Provides modelled river discharge for Automatic Forecast mode and yesterday's river discharge on the River Monitoring Map. **GloFAS discharge values are modelled estimates, not direct measurements from physical river gauges.**
- **Leaflet & OpenStreetMap** (`tile.openstreetmap.org`): Interactive geographical map rendering and standard map tiles (`© OpenStreetMap contributors`).
- **NASA GIBS / GPM IMERG** (`gibs.earthdata.nasa.gov`): Optional daily satellite precipitation rate map overlay (`IMERG_Precipitation_Rate`).
- **ClimateSERV (`datatype=227`, NASA IMERG V07 Early 1-Day)** (`climateserv.servirglobal.net/api/`): Retrieves yesterday's satellite-estimated rainfall for the selected river coordinate on the map panel when available.

---

## Technologies Used

- **Backend**: Python 3.11, FastAPI, Uvicorn, Pydantic, httpx
- **ML & Data**: XGBoost, scikit-learn (`1.6.1`), pandas, numpy, joblib, SHAP (precomputed `TreeExplainer` CSVs)
- **Frontend**: HTML5, CSS3, Vanilla JavaScript (ES6+), Leaflet `1.9.4`

---

## Project Structure

```text
FloodCast_LK_Website/
├── .gitignore
├── README.md
├── requirements.txt
├── run.bat
├── backend/
│   ├── __init__.py
│   ├── artifacts.py
│   ├── features.py
│   ├── locations.py
│   ├── main.py
│   ├── open_meteo.py
│   └── schemas.py
├── frontend/
│   ├── app.js
│   ├── index.html
│   ├── styles.css
│   └── assets/
│       └── images/
│           ├── flood_ai_aerial_damage.jpg
│           ├── flood_ai_village.jpg
│           ├── flood_batticaloa_bridge.jpg
│           ├── flood_bicycle_commuter.jpg
│           ├── flood_people_bus_bike.jpg
│           ├── flood_rescue_monsoon.jpg
│           ├── flood_town_street.jpg
│           └── flood_vanni_monsoon.jpg
└── FloodCast_LK_Website_Bundle/
    └── FloodCast_LK/
        ├── data/
        │   └── processed/
        │       └── floodcast_feature_columns.txt
        ├── models/
        │   ├── floodcast_xgboost_24h.joblib
        │   ├── floodcast_xgboost_48h.joblib
        │   ├── model_metadata.json
        │   ├── prediction_thresholds.csv
        │   └── river_high_flow_thresholds.csv
        └── results/
            ├── final_test_metrics.csv
            ├── per_river_test_results.csv
            └── explainability/
                ├── shap_importance_24h.csv
                └── shap_importance_48h.csv
```

---

## Installation and Setup

> **Note:** `scikit-learn==1.6.1` is pinned in `requirements.txt` to match the serialized `.joblib` model pipelines.

1. **Clone the repository:**
   ```powershell
   git clone <your-repository-url>
   cd FloodCast_LK_Website
   ```
2. **Create a Python virtual environment:**
   ```powershell
   python -m venv .venv
   ```
3. **Activate the virtual environment:**
   ```powershell
   .\.venv\Scripts\activate
   ```
4. **Install dependencies:**
   ```powershell
   pip install -r requirements.txt
   ```

---

## Running the Application

### Option 1: Using `run.bat` (Windows)
```bat
run.bat
```
This activates `.venv`, starts the FastAPI server on `http://127.0.0.1:8000`, and opens it in your default browser.

### Option 2: Manual Startup Command
```powershell
.\.venv\Scripts\activate
python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```
Open **http://127.0.0.1:8000** in your browser.

---

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Returns backend status, loaded horizons (`["24-hour", "48-hour"]`), and river count. |
| `GET` | `/api/metadata` | Returns supported rivers, coordinates, thresholds, model input columns, test metrics, per-river results, and SHAP importance tables. |
| `POST` | `/api/predict` | Manual Forecast: validates `PredictionRequest` (`river`, `observation_date`, current weather & discharge, 6-day `precipitation_history`, 6-day `discharge_history`) and returns 24h & 48h `PredictionResponse`. |
| `POST` | `/api/predict/auto` | Automatic Forecast: accepts `AutoPredictionRequest` (`{"river": "..."}`), fetches the latest overlapping 7-day Open-Meteo Weather + GloFAS window, runs both models, and returns `AutoPredictionResponse` with data provenance. |

---

## Prediction Workflow

1. **Automatic Forecast (`POST /api/predict/auto`)**:
   - User selects one of the eight rivers.
   - `backend/open_meteo.py` queries Open-Meteo Weather Archive (using the river's weather proxy city) and Open-Meteo Flood API (using the river's reference coordinates) for recent days, selects the latest date with complete overlapping 7-day history across both APIs, computes the 18 engineered features, and evaluates both XGBoost models.
2. **Manual Forecast (`POST /api/predict`)**:
   - User selects a river, observation date, current-day weather and discharge inputs, and 6 previous days of rainfall and discharge history (`t-1` through `t-6`).
   - `backend/features.py` computes the exact 18 numerical features and runs both XGBoost models.

---

## Limitations

- FloodCast LK is a **research and educational prototype** and is not calibrated for operational emergency decision-making.
- Model predictions are statistical estimates and may not reflect real-time local river conditions, reservoir releases, or localized flash flooding.
- External data feeds (Open-Meteo Weather Archive, GloFAS, NASA GIBS, ClimateSERV IMERG) can experience reporting delays (typically 1–2+ days) or temporary unavailability.
- The original raw training dataset and model-training notebooks are **not included** in this repository; only the trained `.joblib` pipelines, metadata, and evaluation CSVs are bundled.

---

## Disclaimer

FloodCast LK is **not** an official flood-warning service. Always follow official advisories and emergency instructions from Sri Lankan authorities:
- [Disaster Management Centre (DMC)](https://www.dmc.gov.lk/) — Hotline `117`
- [Department of Meteorology](https://www.meteo.gov.lk/)
- [Irrigation Department](https://www.irrigation.gov.lk/)

---

## Image Credits and Licences

All eight photographs stored in `frontend/assets/images/` are documented below:

| Filename | Description | Creator / Source | Source Page | Licence |
|---|---|---|---|---|
| `flood_batticaloa_bridge.jpg` | Flooded road/causeway in Batticaloa, Sri Lanka | Aravinda Rathnayaka | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Flood_in_Batti_(bridge).jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `flood_people_bus_bike.jpg` | People, bus, and bicycles in rain and floodwater | trokilinochchi | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:People,_bus_and_bike_in_rain_and_floodwater.jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `flood_vanni_monsoon.jpg` | Wide view of monsoon flooding in the Vanni, Sri Lanka | trokilinochchi | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Monsoon_flooding_in_the_Vanni.jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `flood_rescue_monsoon.jpg` | Emergency rescue team assisting a resident during monsoon flooding | trokilinochchi | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Woman_in_Sri_Lanka_rescued_during_monsoon_flooding.jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| `flood_bicycle_commuter.jpg` | Resident pushing a bicycle along a flooded Sri Lankan road | User-supplied (Wikimedia Commons / Sri Lanka floods) | [Category:Floods in Sri Lanka](https://commons.wikimedia.org/wiki/Category:Floods_in_Sri_Lanka) | See source page |
| `flood_town_street.jpg` | Flooded town street and surrounding buildings in Sri Lanka | User-supplied (Wikimedia Commons / Sri Lanka floods) | [Category:Floods in Sri Lanka](https://commons.wikimedia.org/wiki/Category:Floods_in_Sri_Lanka) | See source page |

### AI-Generated Images

- `flood_ai_aerial_damage.jpg` — Illustrative aerial view of severe flood damage (hero slideshow, slide 1).
- `flood_ai_village.jpg` — Illustrative flooded tropical village with red-tiled roofs and palm trees (hero slideshow, last slide).

These illustrative flood-impact images were generated using OpenAI's ChatGPT image-generation tool for the FloodCast LK project. They are AI-generated representations and do not depict verified real-world flood events or locations.

---

## Future Improvements

- Integration with verified local river-gauge telemetry where publicly available.
- Per-prediction local SHAP explanations in addition to global feature importance.
- Automated test suite for API validation and frontend regression checks.
- Containerized deployment configuration for cloud hosting.
