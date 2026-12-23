import json
import sqlite3
from pathlib import Path
from typing import List, Optional

from fastapi import Depends, FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from api.auth import (
    init_auth_db,
    login_user,
    logout_token,
    register_user,
    require_user,
)

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "powerwise.db"
RAW_DIR = BASE_DIR / "data" / "raw"
MODELS_DIR = BASE_DIR / "models"
METRICS_PATH = MODELS_DIR / "metrics.json"
MODEL_PATH = MODELS_DIR / "xgboost_load.json"

app = FastAPI(title="PowerWise AI API", version="1.0.0")


@app.on_event("startup")
def on_startup():
    init_auth_db()

app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"^http://(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|172\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+):(5173|5174|4173)$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

BASE_HOURLY_LOAD: List[float] = [
    1.1, 0.9, 0.8, 0.8, 0.9, 1.3, 1.9, 2.4, 2.1, 1.8, 1.7, 2.0,
    2.3, 2.5, 2.4, 2.2, 2.6, 3.2, 3.8, 4.1, 3.7, 2.9, 2.1, 1.5,
]


class SimulationRequest(BaseModel):
    temp_c: float = 29.0
    ac_hours: float = 6.0
    tariff: float = 6.5
    selected_appliances: List[int] = []


def get_metrics() -> dict:
    if METRICS_PATH.exists():
        try:
            return json.loads(METRICS_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "model_ready": MODEL_PATH.exists(),
        "db_ready": DB_PATH.exists(),
        "metrics": get_metrics(),
    }


class AuthRequest(BaseModel):
    username: str
    password: str


@app.post("/api/auth/register")
def auth_register(req: AuthRequest):
    return register_user(req.username, req.password)


@app.post("/api/auth/login")
def auth_login(req: AuthRequest):
    return login_user(req.username, req.password)


@app.post("/api/auth/logout")
def auth_logout(authorization: Optional[str] = Header(default=None)):
    logout_token(authorization)
    return {"status": "ok"}


@app.get("/api/auth/me")
def auth_me(user: dict = Depends(require_user)):
    return user


@app.get("/api/model-accuracy")
def model_accuracy(_user: dict = Depends(require_user)):
    eval_path = Path(__file__).resolve().parent.parent / "deploy" / "eval_summary.json"
    if not eval_path.exists():
        raise HTTPException(
            status_code=404,
            detail="deploy/eval_summary.json not found. Run deploy/export_eval_summary.py first.",
        )
    return json.loads(eval_path.read_text(encoding="utf-8"))


@app.get("/api/dashboard")
def dashboard(_user: dict = Depends(require_user)):
    metrics = get_metrics()
    forecasts = []
    tariffs = []
    appliances = []
    weather = []

    if DB_PATH.exists():
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row

        forecast_rows = conn.execute(
            """
            SELECT f.forecast_hour, f.predicted_kwh, f.estimated_cost_inr,
                   f.potential_savings_inr, f.recommendation,
                   t.slab_name, t.rate_inr_per_kwh
            FROM FORECAST_ALERT f
            LEFT JOIN TARIFF_SLAB t ON f.slab_id = t.slab_id
            ORDER BY f.forecast_hour ASC
            LIMIT 24
            """
        ).fetchall()
        forecasts = [dict(r) for r in forecast_rows]

        tariff_rows = conn.execute(
            "SELECT slab_id, slab_name, start_hour, end_hour, rate_inr_per_kwh FROM TARIFF_SLAB ORDER BY start_hour"
        ).fetchall()
        tariffs = [dict(r) for r in tariff_rows]

        appliance_rows = conn.execute(
            "SELECT * FROM APPLIANCE ORDER BY is_shiftable DESC"
        ).fetchall()
        appliances = [dict(r) for r in appliance_rows]

        weather_rows = conn.execute(
            "SELECT timestamp, temperature_c FROM WEATHER_CONTEXT ORDER BY timestamp LIMIT 24"
        ).fetchall()
        weather = [dict(r) for r in weather_rows]

        sub_rows = conn.execute(
            """
            SELECT a.name AS appliance_name, SUM(p.energy_kwh) AS total_kwh
            FROM POWER_LOG p
            JOIN APPLIANCE a ON p.appliance_id = a.appliance_id
            GROUP BY a.name
            ORDER BY total_kwh DESC
            """
        ).fetchall()
        sub_metering = [dict(r) for r in sub_rows]

        daily_rows = conn.execute(
            """
            SELECT SUBSTR(p.timestamp, 1, 10) AS day_date, a.name AS appliance_name, SUM(p.energy_kwh) AS day_kwh
            FROM POWER_LOG p
            JOIN APPLIANCE a ON p.appliance_id = a.appliance_id
            GROUP BY day_date, a.name
            ORDER BY day_date ASC
            """
        ).fetchall()
        daily_map = {}
        for r in daily_rows:
            d = r["day_date"]
            if d not in daily_map:
                daily_map[d] = {"date": d, "label": d[5:], "values": {}}
            daily_map[d]["values"][r["appliance_name"]] = round(float(r["day_kwh"]), 3)
        daily_by_category = list(daily_map.values())[-7:]

        conn.close()
    else:
        sub_metering = []
        daily_by_category = []

    total_predicted_kwh = round(sum(f["predicted_kwh"] for f in forecasts), 2)
    total_est_cost = round(sum(f["estimated_cost_inr"] for f in forecasts), 2)
    total_savings = round(sum(f["potential_savings_inr"] for f in forecasts), 2)
    peak_alerts = [f for f in forecasts if f["potential_savings_inr"] > 0]

    dataset_files = [
        ("UCI Household Power Consumption", "household_power_consumption.txt"),
        ("Appliances Energy & Weather", "energydata_complete.csv"),
        ("Indian Electricity Bill Dataset", "electricity_bill_dataset.csv"),
        ("Kaggle Energy Data", "KAG_energydata_complete.csv"),
    ]
    datasets = []
    for label, fname in dataset_files:
        fpath = RAW_DIR / fname
        exists = fpath.exists()
        size_mb = round(fpath.stat().st_size / (1024 * 1024), 2) if exists else 0.0
        datasets.append({"name": label, "file": fname, "exists": exists, "size_mb": size_mb})

    return {
        "metrics": metrics,
        "datasets": datasets,
        "sub_metering": sub_metering,
        "daily_by_category": daily_by_category,
        "sanctioned_load_kw": 7.45,
        "weather_is_fallback": True,
        "summary": {
            "total_predicted_kwh": total_predicted_kwh,
            "total_est_cost_inr": total_est_cost,
            "total_potential_savings_inr": total_savings,
            "peak_alert_count": len(peak_alerts),
        },
        "forecasts": forecasts,
        "tariffs": tariffs,
        "appliances": appliances,
        "weather": weather,
        "architecture_layers": [
            {
                "layer": "Layer 1: Data Ingestion",
                "detail": "UCI Power + Open-Meteo Weather + Empirical ToU Slabs",
                "status": "Active",
            },
            {
                "layer": "Layer 2: SQLite Storage",
                "detail": "powerwise.db (POWER_LOG, APPLIANCE, TARIFF_SLAB, FORECAST_ALERT)",
                "status": "Active" if DB_PATH.exists() else "Missing",
            },
            {
                "layer": "Layer 3: XGBoost ML Engine",
                "detail": f"RMSE {metrics.get('rmse_kwh', 'N/A')} kWh | MAE {metrics.get('mae_kwh', 'N/A')} kWh",
                "status": "Active" if MODEL_PATH.exists() else "Missing",
            },
            {
                "layer": "Layer 4: ToU Load-Shift Optimizer",
                "detail": f"{len(peak_alerts)} peak-shift alerts (Save ₹{total_savings}/day)",
                "status": "Active",
            },
            {
                "layer": "Layer 5: React Frontend",
                "detail": "Vite + React live dashboard connected to FastAPI",
                "status": "Active",
            },
        ],
    }


@app.post("/api/simulate")
def simulate(req: SimulationRequest, _user: dict = Depends(require_user)):
    temp_factor = 1.0 + max(0.0, req.temp_c - 24.0) * 0.035
    appliance_factor = 1.0 + (len(req.selected_appliances) * 0.08) if req.selected_appliances else 1.0
    ac_load = req.ac_hours * 1.45
    hourly = []
    for idx, base in enumerate(BASE_HOURLY_LOAD):
        evening_boost = ac_load / 5.0 if 18 <= idx <= 22 else 0.0
        hourly.append(round((base * temp_factor * appliance_factor) + evening_boost, 2))

    daily_kwh = round(sum(hourly), 1)
    monthly_kwh = round(daily_kwh * 30.0)
    monthly_bill = round(monthly_kwh * req.tariff)

    return {
        "hourly": hourly,
        "daily_kwh": daily_kwh,
        "monthly_kwh": monthly_kwh,
        "monthly_bill": monthly_bill,
    }
