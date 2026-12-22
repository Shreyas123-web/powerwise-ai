import csv
import io
import json
import sqlite3
import zipfile
from collections import defaultdict
from datetime import datetime, timedelta
from pathlib import Path
import joblib
import numpy as np
import requests
from sklearn.preprocessing import MinMaxScaler

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "powerwise.db"
RAW_DIR = BASE_DIR / "data" / "raw"
WEATHER_CACHE = BASE_DIR / "data" / "cache" / "weather_fallback.json"
PROCESSED_CSV = BASE_DIR / "data" / "processed_hourly.csv"
SCALER_PATH = BASE_DIR / "models" / "minmax_scaler.pkl"


def open_uci_stream():
    txt_path = RAW_DIR / "household_power_consumption.txt"
    csv_path = RAW_DIR / "household_power_consumption.csv"
    zip_path = RAW_DIR / "household_power_consumption.zip"

    if txt_path.exists():
        return open(txt_path, "r", encoding="utf-8", errors="ignore"), None
    if csv_path.exists():
        return open(csv_path, "r", encoding="utf-8", errors="ignore"), None
    if zip_path.exists():
        zf = zipfile.ZipFile(zip_path, "r")
        inner = [n for n in zf.namelist() if n.endswith((".txt", ".csv"))][0]
        raw_f = zf.open(inner, "r")
        return io.TextIOWrapper(raw_f, encoding="utf-8", errors="ignore"), zf

    raise FileNotFoundError(
        f"Missing household_power_consumption (.txt, .csv, or .zip) in {RAW_DIR}"
    )


def load_real_temp_profile() -> dict[tuple[int, int], float]:
    app_csv = RAW_DIR / "energydata_complete.csv"
    if not app_csv.exists():
        raise FileNotFoundError(f"Missing energydata_complete.csv in {RAW_DIR}")

    print(f"Reading outdoor temperature telemetry from {app_csv.name}...")
    sums: dict[tuple[int, int], float] = defaultdict(float)
    counts: dict[tuple[int, int], int] = defaultdict(int)

    with open(app_csv, "r", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            try:
                ts = datetime.strptime(row["date"][:19], "%Y-%m-%d %H:%M:%S")
                t_out = float(row["T_out"])
                key = (ts.hour, ts.weekday())
                sums[key] += t_out
                counts[key] += 1
            except (ValueError, KeyError):
                continue

    return {k: (sums[k] / counts[k]) for k in sums}


def fetch_weather_24h(temp_lookup: dict[tuple[int, int], float]) -> tuple[list[dict], bool]:
    WEATHER_CACHE.parent.mkdir(parents=True, exist_ok=True)
    url = (
        "https://api.open-meteo.com/v1/forecast"
        "?latitude=13.9299&longitude=75.5681&hourly=temperature_2m&forecast_days=2"
    )
    try:
        resp = requests.get(url, timeout=5)
        resp.raise_for_status()
        hourly_json = resp.json()["hourly"]
        records = [
            {
                "timestamp": t.replace("T", " "),
                "temperature_c": float(temp),
                "is_fallback": 0,
            }
            for t, temp in zip(hourly_json["time"][:24], hourly_json["temperature_2m"][:24])
        ]
        with open(WEATHER_CACHE, "w", encoding="utf-8") as f:
            json.dump(records, f, indent=2)
        return records, False
    except Exception:
        if WEATHER_CACHE.exists():
            with open(WEATHER_CACHE, "r", encoding="utf-8") as f:
                records = json.load(f)
            for r in records:
                r["is_fallback"] = 1
            return records[:24], True

        now_h = datetime.now().replace(minute=0, second=0, microsecond=0)
        records = []
        for i in range(24):
            ts = now_h + timedelta(hours=i)
            t_val = float(temp_lookup.get((ts.hour, ts.weekday()), 20.0))
            records.append(
                {
                    "timestamp": ts.strftime("%Y-%m-%d %H:%M"),
                    "temperature_c": round(t_val, 2),
                    "is_fallback": 1,
                }
            )
        return records, True


def run_ingestion() -> None:
    temp_lookup = load_real_temp_profile()
    stream, zf = open_uci_stream()

    hourly_buckets: dict[datetime, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0, 0.0])
    min_kw: list[float] = []
    min_kitchen: list[float] = []
    min_laundry: list[float] = []
    min_water_ac: list[float] = []
    min_base: list[float] = []

    print("Resampling UCI 1-minute power logs to hourly records...")
    try:
        first_line = stream.readline()
        sep = ";" if ";" in first_line else ","
        stream.seek(0)
        reader = csv.DictReader(stream, delimiter=sep)

        for idx, row in enumerate(reader):
            if idx >= 250000:
                break
            gap_str = row.get("Global_active_power", "")
            if not gap_str or gap_str == "?":
                continue
            try:
                kw = float(gap_str)
                s1_w = float(row["Sub_metering_1"]) * 60.0
                s2_w = float(row["Sub_metering_2"]) * 60.0
                s3_w = float(row["Sub_metering_3"]) * 60.0
                base_w = max(0.0, kw * 1000.0 - (s1_w + s2_w + s3_w))

                if "Date" in row and "Time" in row and row["Date"]:
                    d, m, y = map(int, row["Date"].split("/"))
                    h = int(row["Time"].split(":")[0])
                    hour_dt = datetime(y, m, d, h)
                else:
                    ts_key = "datetime" if "datetime" in row else "timestamp"
                    hour_dt = datetime.strptime(row[ts_key][:13], "%Y-%m-%d %H")

                b = hourly_buckets[hour_dt]
                b[0] += kw
                b[1] += s1_w
                b[2] += s2_w
                b[3] += s3_w
                b[4] += 1.0

                min_kw.append(kw)
                min_kitchen.append(s1_w)
                min_laundry.append(s2_w)
                min_water_ac.append(s3_w)
                min_base.append(base_w)
            except (ValueError, KeyError, IndexError):
                continue
    finally:
        stream.close()
        if zf is not None:
            zf.close()

    sorted_hours = sorted(hourly_buckets.keys())
    hourly_rows = []
    for dt in sorted_hours:
        sum_kw, sum_s1, sum_s2, sum_s3, cnt = hourly_buckets[dt]
        mean_kw = sum_kw / cnt
        mean_s1 = sum_s1 / cnt
        mean_s2 = sum_s2 / cnt
        mean_s3 = sum_s3 / cnt
        mean_base = max(0.0, mean_kw * 1000.0 - (mean_s1 + mean_s2 + mean_s3))
        hourly_rows.append(
            {
                "dt": dt,
                "timestamp": dt.strftime("%Y-%m-%d %H:%M:%S"),
                "energy_kwh": mean_kw,
                "active_power_w": mean_kw * 1000.0,
                "kitchen_w": mean_s1,
                "laundry_w": mean_s2,
                "water_ac_w": mean_s3,
                "base_w": mean_base,
                "hour": dt.hour,
                "dayofweek": dt.weekday(),
                "is_weekend": 1 if dt.weekday() >= 5 else 0,
                "temperature_c": float(temp_lookup.get((dt.hour, dt.weekday()), 20.0)),
            }
        )

    for i, r in enumerate(hourly_rows):
        r["lag_1h_kwh"] = hourly_rows[i - 1]["energy_kwh"] if i >= 1 else r["energy_kwh"]
        r["lag_24h_kwh"] = hourly_rows[i - 24]["energy_kwh"] if i >= 24 else r["energy_kwh"]

    feature_cols = [
        "hour",
        "dayofweek",
        "is_weekend",
        "temperature_c",
        "lag_1h_kwh",
        "lag_24h_kwh",
    ]
    X_raw = np.array([[r[c] for c in feature_cols] for r in hourly_rows], dtype=np.float64)

    SCALER_PATH.parent.mkdir(parents=True, exist_ok=True)
    scaler = MinMaxScaler()
    scaler.fit(X_raw)
    joblib.dump({"scaler": scaler, "features": feature_cols}, SCALER_PATH)

    appliance_specs = [
        ("Sub_metering_1: Kitchen (Oven/Dishwasher)", round(float(np.percentile(min_kitchen, 99)), 1), 1, "kitchen_w"),
        ("Sub_metering_2: Laundry (Washer/Dryer)", round(float(np.percentile(min_laundry, 99)), 1), 1, "laundry_w"),
        ("Sub_metering_3: Water Heater & AC", round(float(np.percentile(min_water_ac, 99)), 1), 1, "water_ac_w"),
        ("Unmetered Base Load (Lighting/Standby)", round(float(np.percentile(min_base, 99)), 1), 0, "base_w"),
    ]
    derived_sanctioned_kw = round(float(np.percentile(min_kw, 99.9)), 2)

    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("DELETE FROM FORECAST_ALERT")
    cur.execute("DELETE FROM POWER_LOG")
    cur.execute("DELETE FROM APPLIANCE")
    cur.execute("DELETE FROM USER")

    cur.execute(
        "INSERT INTO USER (user_id, name, utility_provider, sanctioned_load_kw) VALUES (?, ?, ?, ?)",
        (1, "Shreyas A & Mithun S", "MESCOM / BESCOM", derived_sanctioned_kw),
    )

    recent = hourly_rows[-168:]
    for idx, (app_name, rated_w, shiftable, col_name) in enumerate(appliance_specs, start=1):
        cur.execute(
            "INSERT INTO APPLIANCE (appliance_id, user_id, name, rated_watts, is_shiftable) VALUES (?, ?, ?, ?, ?)",
            (idx, 1, app_name, float(rated_w), int(shiftable)),
        )
        cur.executemany(
            "INSERT INTO POWER_LOG (appliance_id, timestamp, active_power_w, energy_kwh) VALUES (?, ?, ?, ?)",
            [
                (
                    idx,
                    r["timestamp"],
                    round(float(r[col_name]), 2),
                    round(float(r[col_name]) / 1000.0, 4),
                )
                for r in recent
            ],
        )

    weather_records, offline = fetch_weather_24h(temp_lookup)
    cur.execute("DELETE FROM WEATHER_CONTEXT")
    cur.executemany(
        "INSERT OR REPLACE INTO WEATHER_CONTEXT (timestamp, temperature_c, is_fallback) VALUES (?, ?, ?)",
        [(w["timestamp"], w["temperature_c"], w["is_fallback"]) for w in weather_records],
    )

    conn.commit()
    conn.close()

    csv_cols = ["timestamp", "energy_kwh", "active_power_w"] + feature_cols
    with open(PROCESSED_CSV, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=csv_cols, extrasaction="ignore")
        writer.writeheader()
        writer.writerows(hourly_rows)

    print(f"Processed {len(hourly_rows)} real hourly records into {PROCESSED_CSV.name}")
    print(f"Dataset-derived sanctioned load: {derived_sanctioned_kw} kW")
    print("Dataset-derived appliance ratings:", [(a[0], f"{a[1]} W") for a in appliance_specs])
    print(f"Weather context populated (offline_fallback={offline})")


if __name__ == "__main__":
    run_ingestion()