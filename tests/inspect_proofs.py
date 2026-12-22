import sqlite3
from pathlib import Path
import joblib

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "powerwise.db"
SCALER_PATH = BASE_DIR / "models" / "minmax_scaler.pkl"

conn = sqlite3.connect(DB_PATH)

print("=== [T-3] SQLITE SCHEMA & ROW COUNTS ===")
tables = conn.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
).fetchall()
for (t_name,) in tables:
    cnt = conn.execute(f"SELECT COUNT(*) FROM {t_name}").fetchone()[0]
    print(f"  Table {t_name:<18} -> {cnt} rows")

print("\n=== [T-9] WEATHER CONTEXT & INGESTION SAMPLE ===")
for row in conn.execute("SELECT timestamp, temperature_c, is_fallback FROM WEATHER_CONTEXT LIMIT 5"):
    print(" ", row)

print("\n=== [T-10] MIN-MAX SCALER FEATURE BOUNDS ===")
bundle = joblib.load(SCALER_PATH)
scaler = bundle["scaler"]
for feat, mn, mx in zip(bundle["features"], scaler.data_min_, scaler.data_max_):
    print(f"  {feat:<15} -> min={mn:.4f}, max={mx:.4f}")

print("\n=== [T-6] PEAK LOAD-SHIFTING RECOMMENDATIONS ===")
alerts = conn.execute(
    """
    SELECT forecast_hour, predicted_kwh, estimated_cost_inr, potential_savings_inr, recommendation
    FROM FORECAST_ALERT
    WHERE potential_savings_inr > 0
    LIMIT 5
    """
).fetchall()
if alerts:
    for a in alerts:
        print(" ", a)
else:
    for a in conn.execute(
        "SELECT forecast_hour, predicted_kwh, estimated_cost_inr, recommendation FROM FORECAST_ALERT LIMIT 5"
    ):
        print(" ", a)

conn.close()