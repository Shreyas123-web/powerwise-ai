import csv
import io
import sqlite3
import statistics
import zipfile
from collections import defaultdict
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "powerwise.db"
RAW_DIR = BASE_DIR / "data" / "raw"
BILL_CSV = RAW_DIR / "electricity_bill_dataset.csv"


def load_rates_from_bill_csv() -> tuple[float, float, float]:
    if not BILL_CSV.exists():
        raise FileNotFoundError(f"Missing {BILL_CSV.name} in {RAW_DIR}")

    with open(BILL_CSV, "r", encoding="utf-8") as f:
        rates = [float(row["TariffRate"]) for row in csv.DictReader(f)]

    return (
        round(min(rates), 2),
        round(statistics.median(rates), 2),
        round(max(rates), 2),
    )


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


def derive_data_driven_tou_slabs() -> list[tuple[str, int, int, float]]:
    off_peak_rate, standard_rate, peak_rate = load_rates_from_bill_csv()

    stream, zf = open_uci_stream()
    hourly_sums: dict[int, float] = defaultdict(float)
    hourly_counts: dict[int, int] = defaultdict(int)

    try:
        first_line = stream.readline()
        sep = ";" if ";" in first_line else ","
        stream.seek(0)
        reader = csv.DictReader(stream, delimiter=sep)

        for idx, row in enumerate(reader):
            if idx >= 250000:
                break
            val_str = row.get("Global_active_power", "")
            if not val_str or val_str == "?":
                continue
            try:
                kw = float(val_str)
                if "Time" in row and row["Time"]:
                    hour = int(row["Time"].split(":")[0])
                else:
                    ts_key = "datetime" if "datetime" in row else "timestamp"
                    hour = int(row[ts_key].split(" ")[1].split(":")[0])
                hourly_sums[hour] += kw
                hourly_counts[hour] += 1
            except (ValueError, IndexError):
                continue
    finally:
        stream.close()
        if zf is not None:
            zf.close()

    hourly_avg = {
        h: (hourly_sums[h] / hourly_counts[h]) for h in range(24) if hourly_counts[h] > 0
    }
    sorted_loads = sorted(hourly_avg.values())
    q25_threshold = sorted_loads[int(len(sorted_loads) * 0.25)]
    q75_threshold = sorted_loads[int(len(sorted_loads) * 0.75)]

    hour_tiers: list[tuple[int, str, float]] = []
    for h in range(24):
        load = hourly_avg.get(h, statistics.median(sorted_loads))
        if load <= q25_threshold:
            hour_tiers.append((h, "Off-Peak", off_peak_rate))
        elif load >= q75_threshold:
            hour_tiers.append((h, "Peak", peak_rate))
        else:
            hour_tiers.append((h, "Standard", standard_rate))

    slabs: list[tuple[str, int, int, float]] = []
    curr_name, curr_rate = hour_tiers[0][1], hour_tiers[0][2]
    start_h = 0

    for h in range(1, 24):
        name, rate = hour_tiers[h][1], hour_tiers[h][2]
        if name != curr_name:
            slabs.append((f"{curr_name} ({start_h:02d}:00-{h:02d}:00)", start_h, h, curr_rate))
            curr_name, curr_rate = name, rate
            start_h = h

    slabs.append((f"{curr_name} ({start_h:02d}:00-24:00)", start_h, 24, curr_rate))
    return slabs


def init_db() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    slabs = derive_data_driven_tou_slabs()

    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("PRAGMA foreign_keys = ON;")

    cur.executescript(
        """
        DROP TABLE IF EXISTS FORECAST_ALERT;
        DROP TABLE IF EXISTS POWER_LOG;
        DROP TABLE IF EXISTS APPLIANCE;
        DROP TABLE IF EXISTS WEATHER_CONTEXT;
        DROP TABLE IF EXISTS TARIFF_SLAB;
        DROP TABLE IF EXISTS USER;

        CREATE TABLE USER (
            user_id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            utility_provider TEXT NOT NULL,
            sanctioned_load_kw REAL NOT NULL
        );

        CREATE TABLE APPLIANCE (
            appliance_id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            rated_watts REAL NOT NULL,
            is_shiftable INTEGER NOT NULL DEFAULT 1,
            FOREIGN KEY (user_id) REFERENCES USER(user_id)
        );

        CREATE TABLE TARIFF_SLAB (
            slab_id INTEGER PRIMARY KEY AUTOINCREMENT,
            slab_name TEXT NOT NULL,
            start_hour INTEGER NOT NULL,
            end_hour INTEGER NOT NULL,
            rate_inr_per_kwh REAL NOT NULL
        );

        CREATE TABLE WEATHER_CONTEXT (
            weather_id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT UNIQUE NOT NULL,
            temperature_c REAL NOT NULL,
            is_fallback INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE POWER_LOG (
            log_id INTEGER PRIMARY KEY AUTOINCREMENT,
            appliance_id INTEGER NOT NULL,
            timestamp TEXT NOT NULL,
            active_power_w REAL NOT NULL,
            energy_kwh REAL NOT NULL,
            FOREIGN KEY (appliance_id) REFERENCES APPLIANCE(appliance_id)
        );

        CREATE TABLE FORECAST_ALERT (
            alert_id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            slab_id INTEGER NOT NULL,
            forecast_hour TEXT NOT NULL,
            predicted_kwh REAL NOT NULL,
            estimated_cost_inr REAL NOT NULL,
            potential_savings_inr REAL NOT NULL,
            recommendation TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES USER(user_id),
            FOREIGN KEY (slab_id) REFERENCES TARIFF_SLAB(slab_id)
        );
        """
    )

    cur.executemany(
        "INSERT INTO TARIFF_SLAB (slab_name, start_hour, end_hour, rate_inr_per_kwh) VALUES (?, ?, ?, ?)",
        slabs,
    )

    conn.commit()
    conn.close()
    print(f"Schema initialized at {DB_PATH}")
    print("Empirically derived ToU slabs:")
    for s in slabs:
        print(" ", s)


if __name__ == "__main__":
    init_db()