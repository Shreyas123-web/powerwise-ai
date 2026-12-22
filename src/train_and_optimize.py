import csv
import json
import sqlite3
from datetime import datetime
from pathlib import Path
import joblib
import numpy as np
import xgboost as xgb
from sklearn.metrics import mean_absolute_error, mean_squared_error

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "powerwise.db"
DATA_PATH = BASE_DIR / "data" / "processed_hourly.csv"
SCALER_PATH = BASE_DIR / "models" / "minmax_scaler.pkl"
MODEL_PATH = BASE_DIR / "models" / "xgboost_load.json"
METRICS_PATH = BASE_DIR / "models" / "metrics.json"


def get_slab_info(conn: sqlite3.Connection, hour: int) -> tuple[int, str, float]:
    row = conn.execute(
        "SELECT slab_id, slab_name, rate_inr_per_kwh FROM TARIFF_SLAB WHERE ? >= start_hour AND ? < end_hour",
        (hour, hour),
    ).fetchone()
    if row:
        return int(row[0]), str(row[1]), float(row[2])
    fallback = conn.execute(
        "SELECT slab_id, slab_name, rate_inr_per_kwh FROM TARIFF_SLAB LIMIT 1"
    ).fetchone()
    return int(fallback[0]), str(fallback[1]), float(fallback[2])


def parse_weather_ts(ts_str: str) -> datetime:
    clean = ts_str.replace("T", " ")[:16]
    return datetime.strptime(clean, "%Y-%m-%d %H:%M")


def train_and_forecast() -> None:
    bundle = joblib.load(SCALER_PATH)
    scaler = bundle["scaler"]
    features = bundle["features"]

    with open(DATA_PATH, "r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    X_raw = np.array([[float(r[c]) for c in features] for r in rows], dtype=np.float64)
    y = np.array([float(r["energy_kwh"]) for r in rows], dtype=np.float64)
    X = scaler.transform(X_raw)

    split_idx = int(len(rows) * 0.8)
    X_train, X_test = X[:split_idx], X[split_idx:]
    y_train, y_test = y[:split_idx], y[split_idx:]

    model = xgb.XGBRegressor(
        n_estimators=180,
        max_depth=4,
        learning_rate=0.06,
        subsample=0.85,
        colsample_bytree=0.85,
        n_jobs=2,
        random_state=42,
    )
    model.fit(X_train, y_train)

    preds = model.predict(X_test)
    rmse = float(np.sqrt(mean_squared_error(y_test, preds)))
    mae = float(mean_absolute_error(y_test, preds))
    model.save_model(MODEL_PATH)

    with open(METRICS_PATH, "w", encoding="utf-8") as f:
        json.dump(
            {
                "rmse_kwh": round(rmse, 4),
                "mae_kwh": round(mae, 4),
                "train_rows": split_idx,
                "test_rows": len(y_test),
            },
            f,
            indent=2,
        )

    print(f"XGBoost trained -> RMSE: {rmse:.4f} kWh | MAE: {mae:.4f} kWh")

    conn = sqlite3.connect(DB_PATH)
    weather_rows = conn.execute(
        "SELECT timestamp, temperature_c FROM WEATHER_CONTEXT ORDER BY timestamp LIMIT 24"
    ).fetchall()

    off_peak_rate = float(
        conn.execute("SELECT MIN(rate_inr_per_kwh) FROM TARIFF_SLAB").fetchone()[0]
    )
    peak_rate = float(
        conn.execute("SELECT MAX(rate_inr_per_kwh) FROM TARIFF_SLAB").fetchone()[0]
    )
    base_load_row = conn.execute(
        """
        SELECT AVG(p.energy_kwh)
        FROM POWER_LOG p
        JOIN APPLIANCE a ON p.appliance_id = a.appliance_id
        WHERE a.is_shiftable = 0
        """
    ).fetchone()
    non_shiftable_kwh = float(base_load_row[0]) if base_load_row and base_load_row[0] else 0.35

    last_24 = y[-24:].tolist()
    conn.execute("DELETE FROM FORECAST_ALERT")

    for ts_str, temp_c in weather_rows:
        ts = parse_weather_ts(ts_str)
        lag_1 = last_24[-1]
        lag_24 = last_24[-24] if len(last_24) >= 24 else lag_1

        sample = np.array(
            [[ts.hour, ts.weekday(), int(ts.weekday() >= 5), float(temp_c), lag_1, lag_24]],
            dtype=np.float64,
        )
        scaled_sample = scaler.transform(sample)
        pred_kwh = float(np.clip(model.predict(scaled_sample)[0], 0.1, 8.0))
        last_24.append(pred_kwh)

        slab_id, slab_name, rate = get_slab_info(conn, ts.hour)
        est_cost = pred_kwh * rate
        is_heavy_peak = (rate >= peak_rate) and (pred_kwh * 1000.0 > 1000.0)

        if is_heavy_peak:
            shiftable_kwh = max(0.0, pred_kwh - non_shiftable_kwh)
            savings = shiftable_kwh * (rate - off_peak_rate)
            rec = (
                f"ALERT: Peak load ({pred_kwh * 1000:.0f}W) in {slab_name} (Rs {rate:.2f}/kWh). "
                f"Shift heavy sub-metered loads to Off-Peak (Rs {off_peak_rate:.2f}/kWh) to save Rs {savings:.2f}."
            )
        else:
            savings = 0.0
            rec = f"Optimal: {slab_name} (Rs {rate:.2f}/kWh). No load shift required."

        conn.execute(
            """
            INSERT INTO FORECAST_ALERT
            (user_id, slab_id, forecast_hour, predicted_kwh, estimated_cost_inr, potential_savings_inr, recommendation)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                1,
                slab_id,
                ts.strftime("%Y-%m-%d %H:00"),
                round(pred_kwh, 3),
                round(est_cost, 2),
                round(savings, 2),
                rec,
            ),
        )

    conn.commit()
    conn.close()
    print("24-hour ToU forecast and load-shifting alerts written to SQLite.")


if __name__ == "__main__":
    train_and_forecast()