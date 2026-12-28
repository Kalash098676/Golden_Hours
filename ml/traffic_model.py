"""The made-up rules that create our simulated traffic.

Nothing here was measured on real roads. The shapes (rush hours, busier main
roads, quieter weekends) are reasonable guesses, chosen so that there is a
pattern to learn, plus noise that no model can predict.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd

GRAPH_FILE = Path(__file__).parent.parent / "backend" / "data" / "graph.json"
CITY_CENTRE = (12.9784, 77.6408)  # 100 Feet Road, assumed to be the busiest area

# How strongly each road type slows down in heavy traffic.
SENSITIVITY = {
    "primary": 1.0,
    "secondary": 0.85,
    "tertiary": 0.65,
    "unclassified": 0.4,
    "residential": 0.25,
    "living_street": 0.12,
}


def load_segments():
    """One row per directed road segment in the graph."""
    graph = json.loads(GRAPH_FILE.read_text(encoding="utf-8"))
    rows = []
    for edge in graph["edges"]:
        middle = edge["geometry"][len(edge["geometry"]) // 2]
        rows.append(
            {
                "edge_id": edge["id"],
                "road_type": edge["roadType"].replace("_link", ""),
                "speed_kmh": edge["speedKmh"],
                "length_m": edge["length"],
                "lat": middle[0],
                "lon": middle[1],
                "free_flow_s": edge["length"] / (edge["speedKmh"] / 3.6),
            }
        )
    return pd.DataFrame(rows)


def bump(hour, centre, width, height):
    """A smooth hill: highest at `centre`, fading over about `width` hours."""
    return height * np.exp(-((hour - centre) ** 2) / (2 * width**2))


def busyness(hour, is_weekend):
    """How busy the city is at an hour: about 0 at night, about 1 at rush hour."""
    hour = np.asarray(hour, dtype=float)
    weekday = bump(hour, 9.5, 1.3, 1.0) + bump(hour, 18.5, 1.8, 1.2) + bump(hour, 14, 3, 0.35)
    weekend = bump(hour, 13, 3, 0.45) + bump(hour, 19, 2, 0.7)
    return np.where(is_weekend, weekend, weekday)


def location_factor(lat, lon):
    """1.4 at the busiest place, falling towards 0.8 about 2 km away."""
    metres = np.hypot((lat - CITY_CENTRE[0]) * 111_000, (lon - CITY_CENTRE[1]) * 108_000)
    return 0.8 + 0.6 * np.exp(-metres / 700)
