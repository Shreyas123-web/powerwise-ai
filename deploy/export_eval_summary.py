import csv
import json
from datetime import datetime, timedelta
from pathlib import Path
import joblib
import numpy as np
import xgboost as xgb
from sklearn.metrics import mean_absolute_error, mean_squared_error

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_PATH = BASE_DIR / "data" / "processed_hourly.csv"
SCALER_PATH = BASE_DIR / "models" / "minmax_scaler.pkl"
MODEL_PATH = BASE_DIR / "models" / "xgboost_load.json"
OUT_PATH = BASE_DIR / "deploy" / "eval_summary.json"


def _compute_daily_acc(y_arr: np.ndarray, p_arr: np.ndarray) -> float:
    n_days = len(y_arr) // 24
    daily_accs = []
    for d in range(n_days):
        act_day = float(np.sum(y_arr[d * 24 : (d + 1) * 24]))
        pred_day = float(np.sum(p_arr[d * 24 : (d + 1) * 24]))
        if act_day > 0:
            daily_accs.append(max(0.0, 1.0 - abs(act_day - pred_day) / act_day))
    return round(float(np.mean(daily_accs) * 100.0), 1) if daily_accs else 0.0


def export_summary() -> None:
    bundle = joblib.load(SCALER_PATH)
    scaler = bundle["scaler"]
    features = bundle["features"]

    with open(DATA_PATH, "r", encoding="utf-8") as f:
        rows = list(csv.DictReader(f))

    X_raw = np.array([[float(r[c]) for c in features] for r in rows], dtype=np.float64)
    y = np.array([float(r["energy_kwh"]) for r in rows], dtype=np.float64)
    X = scaler.transform(X_raw)

    split_idx = int(len(rows) * 0.8)
    X_test = X[split_idx:]
    y_test = y[split_idx:]
    test_rows = rows[split_idx:]

    model = xgb.XGBRegressor()
    model.load_model(MODEL_PATH)
    preds = np.clip(model.predict(X_test), 0.1, 8.0)

    rmse = float(np.sqrt(mean_squared_error(y_test, preds)))
    mae = float(mean_absolute_error(y_test, preds))
    y_test_mean = float(np.mean(y_test))
    daily_accuracy_pct = _compute_daily_acc(y_test, preds)
    peak_acc_pct = round(float(np.mean((y_test > 1.0) == (preds > 1.0)) * 100.0), 1)

    # Last 48 hours of test set
    tail_n = min(48, len(y_test))
    series_48h = [
        {
            "hour": i + 1,
            "actual_kwh": round(float(y_test[-tail_n + i]), 3),
            "predicted_kwh": round(float(preds[-tail_n + i]), 3),
        }
        for i in range(tail_n)
    ]

    # (#4) Baseline comparison: Naive "Same hour yesterday" (t - 24h)
    ts_to_kwh = {}
    for r in rows:
        ts_to_kwh[r["timestamp"]] = float(r["energy_kwh"])

    matched_y, matched_xgb, matched_naive = [], [], []
    dropped = 0
    for i, r in enumerate(test_rows):
        ts_str = r["timestamp"]
        dt = datetime.strptime(ts_str[:16], "%Y-%m-%d %H:%M")
        lag_ts = (dt - timedelta(hours=24)).strftime("%Y-%m-%d %H:%M:%S")
        lag_ts_short = (dt - timedelta(hours=24)).strftime("%Y-%m-%d %H:%M")
        naive_val = ts_to_kwh.get(lag_ts, ts_to_kwh.get(lag_ts_short))
        if naive_val is None:
            dropped += 1
            continue
        matched_y.append(float(y_test[i]))
        matched_xgb.append(float(preds[i]))
        matched_naive.append(float(naive_val))

    my = np.array(matched_y, dtype=np.float64)
    mx = np.array(matched_xgb, dtype=np.float64)
    mn = np.array(matched_naive, dtype=np.float64)

    xgb_mae = float(mean_absolute_error(my, mx))
    xgb_rmse = float(np.sqrt(mean_squared_error(my, mx)))
    xgb_daily = _compute_daily_acc(my, mx)
    xgb_peak = round(float(np.mean((my > 1.0) == (mx > 1.0)) * 100.0), 1)

    naive_mae = float(mean_absolute_error(my, mn))
    naive_rmse = float(np.sqrt(mean_squared_error(my, mn)))
    naive_daily = _compute_daily_acc(my, mn)
    naive_peak = round(float(np.mean((my > 1.0) == (mn > 1.0)) * 100.0), 1)

    baseline_comparison = {
        "name": "Same hour yesterday (t - 24h)",
        "matched_rows": len(matched_y),
        "dropped_missing_lag_rows": dropped,
        "xgboost": {
            "mae_kwh": round(xgb_mae, 4),
            "rmse_kwh": round(xgb_rmse, 4),
            "daily_accuracy_pct": xgb_daily,
            "peak_alert_accuracy_pct": xgb_peak,
        },
        "naive": {
            "mae_kwh": round(naive_mae, 4),
            "rmse_kwh": round(naive_rmse, 4),
            "daily_accuracy_pct": naive_daily,
            "peak_alert_accuracy_pct": naive_peak,
        },
        "delta": {
            "mae_improvement_pct": round((naive_mae - xgb_mae) / naive_mae * 100.0, 1) if naive_mae > 0 else 0.0,
            "rmse_improvement_pct": round((naive_rmse - xgb_rmse) / naive_rmse * 100.0, 1) if naive_rmse > 0 else 0.0,
            "daily_accuracy_delta_pts": round(xgb_daily - naive_daily, 1),
            "peak_accuracy_delta_pts": round(xgb_peak - naive_peak, 1),
        },
    }

    # (#6) Historical unusual-usage alerts: residual > 2 * RMSE
    threshold_kwh = round(2.0 * rmse, 4)
    alerts = []
    for i, r in enumerate(test_rows):
        actual_val = float(y_test[i])
        pred_val = float(preds[i])
        excess = actual_val - pred_val
        if excess > threshold_kwh:
            severity = "High" if excess >= 3.0 * rmse else "Moderate"
            alerts.append(
                {
                    "timestamp": r["timestamp"],
                    "actual_kwh": round(actual_val, 3),
                    "predicted_kwh": round(pred_val, 3),
                    "excess_kwh": round(excess, 3),
                    "severity": severity,
                }
            )
    alerts.sort(key=lambda a: a["excess_kwh"], reverse=True)

    unusual_usage_alerts = {
        "scope": "Held-out historical test split",
        "rule": "actual_kwh - predicted_kwh > 2 × RMSE",
        "threshold_kwh": threshold_kwh,
        "evaluated_rows": len(y_test),
        "alert_count": len(alerts),
        "alert_rate_pct": round(len(alerts) / len(y_test) * 100.0, 2) if len(y_test) else 0.0,
        "top_alerts": alerts[:5],
    }

    summary = {
        "granularity": "hourly",
        "rmse_kwh": round(rmse, 4),
        "mae_kwh": round(mae, 4),
        "y_test_mean_kwh": round(y_test_mean, 4),
        "train_rows": split_idx,
        "test_rows": len(y_test),
        "daily_accuracy_pct": daily_accuracy_pct,
        "peak_alert": {
            "threshold_w": 1000,
            "accuracy_pct": peak_acc_pct,
        },
        "series_48h": series_48h,
        "baseline_comparison": baseline_comparison,
        "unusual_usage_alerts": unusual_usage_alerts,
    }

    OUT_PATH.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"Exported {OUT_PATH}")
    print("Baseline:", json.dumps(baseline_comparison))
    print("Unusual alerts:", unusual_usage_alerts["alert_count"], "top1:", unusual_usage_alerts["top_alerts"][:1])


if __name__ == "__main__":
    export_summary()
