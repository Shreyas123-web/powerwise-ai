import platform
import sqlite3
import sys
from pathlib import Path
import joblib
import numpy as np
import plotly
import requests
import sklearn
import xgboost as xgb

BASE_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BASE_DIR / "data" / "raw"


def check_datasets() -> str:
    uci_ok = any(
        (RAW_DIR / name).exists()
        for name in (
            "household_power_consumption.txt",
            "household_power_consumption.csv",
            "household_power_consumption.zip",
        )
    )
    weather_ok = (RAW_DIR / "energydata_complete.csv").exists()
    bill_ok = (RAW_DIR / "electricity_bill_dataset.csv").exists()
    return f"UCI_Power={uci_ok} | Appliances_Temp={weather_ok} | Indian_Bill={bill_ok}"


def check_sqlite() -> str:
    conn = sqlite3.connect(":memory:")
    cur = conn.cursor()
    cur.execute("CREATE TABLE healthcheck (id INTEGER PRIMARY KEY, status TEXT);")
    cur.execute("INSERT INTO healthcheck (status) VALUES ('OK');")
    result = cur.execute("SELECT status FROM healthcheck;").fetchone()[0]
    conn.close()
    return f"SQLite {sqlite3.sqlite_version} -> {result}"


def check_xgboost() -> str:
    X = np.random.rand(64, 6)
    y = np.random.rand(64)
    model = xgb.XGBRegressor(n_estimators=10, max_depth=3, n_jobs=2, random_state=42)
    model.fit(X, y)
    pred = float(model.predict(X[:1])[0])
    return f"XGBoost {xgb.__version__} -> sample inference {pred:.4f} kWh"


def check_weather_api() -> str:
    url = (
        "https://api.open-meteo.com/v1/forecast"
        "?latitude=13.9299&longitude=75.5681&hourly=temperature_2m&forecast_days=1"
    )
    try:
        resp = requests.get(url, timeout=4)
        resp.raise_for_status()
        temps = resp.json()["hourly"]["temperature_2m"]
        return f"Open-Meteo API Online -> next-hour temp {temps[0]} C"
    except Exception as exc:
        return f"Open-Meteo API Offline ({type(exc).__name__}) -> offline fallback ready"


if __name__ == "__main__":
    print(f"Platform : {platform.system()} ({platform.machine()}) | Python {sys.version.split()[0]}")
    print(
        f"Libraries: NumPy {np.__version__}, Sklearn {sklearn.__version__}, "
        f"Plotly {plotly.__version__}, Joblib {joblib.__version__}"
    )
    print(f"Datasets : {check_datasets()}")
    print(f"Database : {check_sqlite()}")
    print(f"ML Engine: {check_xgboost()}")
    print(f"Weather  : {check_weather_api()}")