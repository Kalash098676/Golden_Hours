"""The made-up rules that decide where and when simulated emergencies happen.

There are no real call records here. The five busy places and their hours are
invented, so that there is a pattern to find. The planner never sees these
rules, only the simulated calls that they produced.
"""

import json

import numpy as np
import pandas as pd

from traffic_model import GRAPH_FILE, bump

CELL_M = 300  # zones are squares of this size
METRES_PER_LAT = 111_000
METRES_PER_LON = 108_200  # at 13 degrees north
CALLS_PER_DAY = 120
TYPES = ["cardiac", "accident", "stroke", "maternity", "other"]
SEVERITY_SHARES = [0.2, 0.4, 0.4]  # critical, serious, normal

# Position inside the map (0 to 1 from south-west), width in metres, share of
# all calls, and the hour it is busiest (weekday, weekend) with how long.
HOTSPOTS = [
    {"at": (0.75, 0.30), "width": 220, "share": 0.18, "weekday": (13, 3.0), "weekend": (13, 1.5)},
    {"at": (0.30, 0.70), "width": 260, "share": 0.16, "weekday": (8, 2.0), "weekend": (10, 3.0)},
    {"at": (0.55, 0.55), "width": 200, "share": 0.14, "weekday": (19, 2.5), "weekend": (20, 3.5)},
    {"at": (0.20, 0.20), "width": 300, "share": 0.12, "weekday": (21, 4.0), "weekend": (16, 5.0)},
    {"at": (0.85, 0.80), "width": 240, "share": 0.10, "weekday": (6, 3.0), "weekend": (7, 3.0)},
]
HOURS = np.arange(24)


def load_places():
    """Every road node, with its zone."""
    graph = json.loads(GRAPH_FILE.read_text(encoding="utf-8"))
    box = graph["meta"]["bbox"]
    places = pd.DataFrame(graph["nodes"])[["id", "lat", "lon"]]
    places["north_m"] = (places["lat"] - box["south"]) * METRES_PER_LAT
    places["east_m"] = (places["lon"] - box["west"]) * METRES_PER_LON
    places["row"] = (places["north_m"] // CELL_M).astype(int)
    places["column"] = (places["east_m"] // CELL_M).astype(int)
    places["zone"] = places["row"].astype(str) + "-" + places["column"].astype(str)
    return places


def city_by_hour(is_weekend):
    """How many of a day's calls come in each hour. Adds up to CALLS_PER_DAY."""
    shape = 0.35 + bump(HOURS, 10, 2.5, 0.8) + bump(HOURS, 18.5, 2.8, 1.0)
    if is_weekend:
        shape = 0.45 + bump(HOURS, 13, 4, 0.6) + bump(HOURS, 21, 2.5, 0.9)
    return CALLS_PER_DAY * shape / shape.sum()


def true_rates(places, is_weekend):
    """Expected calls per hour for every place (rows) and hour (columns)."""
    north, east = places["north_m"].to_numpy(), places["east_m"].to_numpy()
    shares = np.zeros((len(places), 24))
    left = np.ones(24)
    for spot in HOTSPOTS:
        distance = np.hypot(north - spot["at"][0] * north.max(), east - spot["at"][1] * east.max())
        near = np.exp(-(distance**2) / (2 * spot["width"] ** 2))
        peak, length = spot["weekend" if is_weekend else "weekday"]
        away = np.minimum(np.abs(HOURS - peak), 24 - np.abs(HOURS - peak))
        share = spot["share"] * (0.3 + 1.7 * np.exp(-(away**2) / (2 * length**2)))
        shares += np.outer(near / near.sum(), share)
        left = left - share
    shares += np.outer(np.full(len(places), 1 / len(places)), left)  # and everywhere a few
    return shares * city_by_hour(is_weekend)


def simulate_calls(places, days, seed):
    """One row per call, in order of time. Day 0 is a Monday."""
    rng = np.random.default_rng(seed)
    rates = {weekend: true_rates(places, weekend) for weekend in (False, True)}
    parts = []
    for day in range(days):
        rate = rates[day % 7 >= 5] * rng.lognormal(0, 0.1)  # some days are busier overall
        place, hour = np.nonzero(counts := rng.poisson(rate))
        repeat = counts[place, hour]
        place, hour = np.repeat(place, repeat), np.repeat(hour, repeat)
        parts.append(
            pd.DataFrame({
                "day": day,
                "second": hour * 3600 + rng.integers(0, 3600, len(place)),
                "node": places["id"].to_numpy()[place],
                "zone": places["zone"].to_numpy()[place],
                "type": rng.choice(TYPES, len(place)),
                "severity": rng.choice([1, 2, 3], len(place), p=SEVERITY_SHARES),
            }).sort_values(["second", "node"])
        )
    return pd.concat(parts, ignore_index=True)
