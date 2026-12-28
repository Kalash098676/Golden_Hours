"""Creates 8 weeks of simulated travel times. Run: python generate_data.py"""

from pathlib import Path

import numpy as np
import pandas as pd

from traffic_model import SENSITIVITY, busyness, load_segments, location_factor

SEED = 42
DAYS = 56
START_DATE = "2026-01-05"  # a Monday
OUTPUT = Path(__file__).parent / "data" / "traffic.csv.gz"

# Chance that a segment is measured in a given hour. Quiet roads get few
# measurements, as they would from real vehicle GPS data.
MEASURED_CHANCE = {
    "primary": 0.25,
    "secondary": 0.2,
    "tertiary": 0.15,
    "unclassified": 0.08,
    "residential": 0.05,
    "living_street": 0.03,
}


def generate(segments, days=DAYS, seed=SEED):
    rng = np.random.default_rng(seed)
    count = len(segments)
    # Some roads are simply worse than others, for reasons not in our features.
    own_factor = rng.lognormal(0, 0.25, count)
    strength = (
        segments["road_type"].map(SENSITIVITY).to_numpy()
        * own_factor
        * location_factor(segments["lat"].to_numpy(), segments["lon"].to_numpy())
    )
    chance = segments["road_type"].map(MEASURED_CHANCE).to_numpy()
    free_flow = segments["free_flow_s"].to_numpy()

    parts = []
    for day in range(days):
        is_weekend = day % 7 >= 5
        day_factor = rng.lognormal(0, 0.12)  # some days are busier overall
        for hour in range(24):
            seen = np.flatnonzero(rng.random(count) < chance)
            slowdown = 1 + strength[seen] * busyness(hour, is_weekend) * day_factor
            noise = rng.lognormal(0, 0.12, len(seen))
            incident = np.where(rng.random(len(seen)) < 0.01, rng.uniform(1.5, 2.5, len(seen)), 1)
            parts.append(
                pd.DataFrame(
                    {
                        "segment": seen,
                        "day": day,
                        "hour": hour,
                        "travel_time_s": (free_flow[seen] * slowdown * noise * incident).round(2),
                    }
                )
            )
    rows = pd.concat(parts, ignore_index=True)
    rows["edge_id"] = segments["edge_id"].to_numpy()[rows.pop("segment")]
    rows["date"] = (pd.Timestamp(START_DATE) + pd.to_timedelta(rows["day"], unit="D")).dt.date
    return rows[["edge_id", "date", "day", "hour", "travel_time_s"]]


if __name__ == "__main__":
    data = generate(load_segments())
    OUTPUT.parent.mkdir(exist_ok=True)
    data.to_csv(OUTPUT, index=False, compression={"method": "gzip", "mtime": 0})
    print(f"Saved {len(data):,} simulated measurements over {DAYS} days to {OUTPUT.name}")
