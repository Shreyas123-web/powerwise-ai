import json, pathlib, pickle, time
import numpy as np
import pandas as pd
import xgboost as xgb

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "data" / "processed_hourly.csv"
MODEL_PATH = ROOT / "models" / "xgboost_load.json"
SCALER_PATH = ROOT / "models" / "minmax_scaler.pkl"
METRICS_PATH = ROOT / "models" / "metrics.json"

FEATS = ["hour", "dayofweek", "is_weekend", "temperature_c", "lag_1h_kwh", "lag_24h_kwh"]
PEAK_HOURS = {8, 18, 19, 20, 21, 22}

def load_scaler(path):
    try:
        import joblib
        sc = joblib.load(path)
    except Exception:
        with open(path, "rb") as f:
            sc = pickle.load(f)
    if isinstance(sc, dict):
        sc = next((v for v in sc.values() if hasattr(v, "transform")), sc)
    return sc

def main():
    saved_metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
    df = pd.read_csv(DATA_PATH)
    work = df.dropna(subset=FEATS + ["energy_kwh"]).copy()
    split = int(len(work) * 0.8)
    test = work.iloc[split:].copy()

    scaler = load_scaler(SCALER_PATH)
    has_names = hasattr(scaler, "feature_names_in_")
    use_feats = list(scaler.feature_names_in_) if has_names else FEATS

    model = xgb.XGBRegressor()
    model.load_model(str(MODEL_PATH))

    X_raw = test[use_feats] if has_names else test[use_feats].to_numpy(dtype=np.float64)
    X_test = scaler.transform(X_raw)
    y_true = test["energy_kwh"].to_numpy(dtype=float)
    y_pred = model.predict(X_test)

    err = y_true - y_pred
    mae = float(np.mean(np.abs(err)))
    rmse = float(np.sqrt(np.mean(err ** 2)))
    r2 = float(1.0 - np.sum(err ** 2) / np.sum((y_true - np.mean(y_true)) ** 2))
    wape = float(np.sum(np.abs(err)) / np.sum(np.abs(y_true)) * 100.0)
    within_05 = float(np.mean(np.abs(err) <= 0.5) * 100.0)

    b_err = y_true - test["lag_24h_kwh"].to_numpy(dtype=float)
    b_rmse = float(np.sqrt(np.mean(b_err ** 2)))
    b_mae = float(np.mean(np.abs(b_err)))

    dt = pd.to_datetime(test["timestamp"])
    daily = (
        pd.DataFrame({"d": dt.dt.normalize(), "y": y_true, "p": y_pred})
        .groupby("d")
        .agg(y=("y", "sum"), p=("p", "sum"), n=("y", "count"))
    )
    daily = daily[daily["n"] == 24]
    dwape = float(np.sum(np.abs(daily["y"] - daily["p"])) / np.sum(np.abs(daily["y"])) * 100.0)

    pm = test["hour"].isin(PEAK_HOURS).to_numpy()
    yt_b, yp_b = y_true[pm] > 1.0, y_pred[pm] > 1.0
    tp, tn = int((yt_b & yp_b).sum()), int((~yt_b & ~yp_b).sum())
    fp, fn = int((~yt_b & yp_b).sum()), int((yt_b & ~yp_b).sum())
    pk_acc = (tp + tn) / len(yt_b) * 100.0
    prec = tp / max(tp + fp, 1) * 100.0
    rec = tp / max(tp + fn, 1) * 100.0
    f1 = 2 * prec * rec / max(prec + rec, 1e-9)

    print("=== VERIFICATION SUMMARY ===")
    print(f"metrics.json -> RMSE: {saved_metrics.get('rmse_kwh')} | MAE: {saved_metrics.get('mae_kwh')} | rows: {saved_metrics.get('train_rows')}/{saved_metrics.get('test_rows')}")
    print(f"Reproduced   -> RMSE: {rmse:.4f} | MAE: {mae:.4f} | rows: {split}/{len(test)}")
    print(f"R2: {r2:.4f} | Hourly WAPE: {wape:.1f}% (1-WAPE: {100-wape:.1f}%) | Within +-0.5 kWh: {within_05:.1f}%")
    print(f"Baseline lag_24h -> RMSE: {b_rmse:.4f} | MAE: {b_mae:.4f} (XGBoost lower by {(b_rmse-rmse)/b_rmse*100:.1f}% RMSE, {(b_mae-mae)/b_mae*100:.1f}% MAE)")
    print(f"Daily ({len(daily)} full days) -> WAPE: {dwape:.1f}% | Daily Accuracy: {100-dwape:.1f}%")
    print(f"Peak alerts ({len(yt_b)} hrs) -> Acc: {pk_acc:.1f}% | Prec: {prec:.1f}% | Rec: {rec:.1f}% | F1: {f1:.1f}% (TP={tp}, TN={tn}, FP={fp}, FN={fn})")
    print(f"Scaler fitted with feature names: {has_names} | sklearn_ver_in_pkl: {getattr(scaler, '_sklearn_version', 'unknown')}")

    seed_row = test.iloc[0]
    lag24_vals = test["lag_24h_kwh"].iloc[:24].to_numpy(dtype=np.float64)
    base_dow = float(seed_row["dayofweek"])
    is_wknd = 1.0 if base_dow >= 5 else 0.0
    base_temp = float(seed_row["temperature_c"])

    def run_24h_loop():
        lag1 = float(seed_row["lag_1h_kwh"])
        preds = []
        for h in range(24):
            vec = np.array([[float(h), base_dow, is_wknd, base_temp, lag1, lag24_vals[h]]], dtype=np.float64)
            x_in = pd.DataFrame(vec, columns=use_feats) if has_names else vec
            x_s = scaler.transform(x_in)
            p = float(model.predict(x_s)[0])
            preds.append(p)
            lag1 = p
        return preds

    for _ in range(5):
        run_24h_loop()
    times_ms = []
    for _ in range(50):
        t0 = time.perf_counter()
        run_24h_loop()
        times_ms.append((time.perf_counter() - t0) * 1000.0)

    print("\n=== 24-HOUR RECURSIVE LOOP LATENCY (50 runs) ===")
    print(f"Median: {np.median(times_ms):.2f} ms | Min: {np.min(times_ms):.2f} ms | Max: {np.max(times_ms):.2f} ms")

if __name__ == "__main__":
    main()
