import gc
import sys
from datetime import datetime
from pathlib import Path
from train_and_optimize import train_and_forecast

BASE_DIR = Path(__file__).resolve().parent.parent
LOG_PATH = BASE_DIR / "retrain.log"


def run_offpeak_retrain() -> None:
    start_ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    print(f"[{start_ts}] Starting off-peak batch retraining (low-RAM mode, n_jobs=2)...")
    train_and_forecast()
    gc.collect()

    mem_msg = "Low-RAM batch guard active (n_jobs=2, gc.collect)"
    if sys.platform != "win32":
        import resource
        rss_mb = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024.0
        mem_msg = f"Peak RSS memory: {rss_mb:.1f} MB"

    end_ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    summary = f"[{end_ts}] Off-peak batch retrain completed | {mem_msg}"
    with open(LOG_PATH, "a", encoding="utf-8") as f:
        f.write(summary + "\n")
    print(summary)


if __name__ == "__main__":
    run_offpeak_retrain()
