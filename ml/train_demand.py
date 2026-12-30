"""Compares six ways to predict where the next calls come from.

Run: python train_demand.py

Weeks 1-20 teach, weeks 21-24 choose the best method, and weeks 25-28 give the
final score. The calls of weeks 21-28 are saved for the day experiments of the
backend, so the planner is also tested on days that nobody learned from.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.cluster import DBSCAN, KMeans
from sklearn.ensemble import RandomForestRegressor

from demand_model import CELL_M, TYPES, load_places, simulate_calls

SEED = 77
TRAIN_DAYS = range(0, 140)
CHOOSE_DAYS = range(140, 168)
TEST_DAYS = range(168, 196)
OUTPUT = Path(__file__).parent / "output"
DEMAND_FILE = Path(__file__).parent.parent / "backend" / "data" / "demand.json"  # the server needs it


class Zones:
    def __init__(self, places):
        table = places.groupby("zone").agg(
            places=("id", "size"), row=("row", "first"), column=("column", "first"),
            lat=("lat", "mean"), lon=("lon", "mean"), north=("north_m", "mean"), east=("east_m", "mean"),
        )
        self.table = table.sort_values(["row", "column"])
        self.names = list(self.table.index)

    def counts(self, calls, days):
        """Calls per zone, day type (0 weekday, 1 weekend) and hour, and the number of days of each type."""
        calls = calls[calls["day"].isin(days)]
        result = np.zeros((len(self.names), 2, 24))
        zone = pd.Index(self.names).get_indexer(calls["zone"])
        np.add.at(result, (zone, (calls["day"] % 7 >= 5).astype(int), calls["second"] // 3600), 1)
        weekend = sum(day % 7 >= 5 for day in days)
        return result, np.array([len(days) - weekend, weekend])


def with_city_total(shape, counts, number_of_days):
    """Every method gets the same number of calls per hour for the whole city. They differ only in WHERE."""
    city = counts.sum(axis=0) / number_of_days[:, None]
    # A little everywhere, because "never seen" does not mean "impossible".
    shape = shape / shape.sum(axis=0) * 0.98 + 0.02 / len(shape)
    return shape * city


def equal_everywhere(zones, counts, **_):
    return np.repeat(zones.table["places"].to_numpy(float)[:, None], 48, axis=1).reshape(-1, 2, 24)


def plain_average(zones, counts, number_of_days, **_):
    return counts / number_of_days[None, :, None]


def smoothed_average(zones, counts, number_of_days, metres=250, hours=1.5, **_):
    """Neighbouring zones and hours help each other, because each has only a few calls."""
    north, east = zones.table["north"].to_numpy(), zones.table["east"].to_numpy()
    distance = np.hypot(north[:, None] - north, east[:, None] - east)
    in_space = np.exp(-(distance**2) / (2 * metres**2))
    gap = np.abs(np.arange(24)[:, None] - np.arange(24))
    in_time = np.exp(-(np.minimum(gap, 24 - gap) ** 2) / (2 * hours**2))
    rate = np.einsum("zy,ydh,hk->zdk", in_space, counts, in_time)
    exposure = in_space @ zones.table["places"].to_numpy(float)  # zones at the edge have fewer neighbours
    return rate / exposure[:, None, None] * zones.table["places"].to_numpy(float)[:, None, None] / number_of_days[None, :, None]


def around_centres(zones, places, calls, labels, spread_floor=100):
    """Calls near a cluster's centre are likely. Calls without a cluster can come from anywhere."""
    at = places.set_index("id").loc[calls["node"], ["north_m", "east_m"]].to_numpy()
    zone_at = zones.table[["north", "east"]].to_numpy()
    size = zones.table["places"].to_numpy(float)
    weekend, hour = (calls["day"] % 7 >= 5).astype(int).to_numpy(), (calls["second"] // 3600).to_numpy()
    result = np.zeros((len(zone_at), 2, 24))
    for label in np.unique(labels):
        mine = labels == label
        if label == -1:
            near = size / size.sum()
        else:
            centre = at[mine].mean(axis=0)
            spread = max(spread_floor, np.sqrt(((at[mine] - centre) ** 2).sum(axis=1).mean() / 2))
            near = size * np.exp(-((zone_at - centre) ** 2).sum(axis=1) / (2 * spread**2))
            near = near / near.sum()
        by_time = np.zeros((2, 24))
        np.add.at(by_time, (weekend[mine], hour[mine]), 1)
        result += near[:, None, None] * by_time
    return result


def k_means(zones, places, calls, clusters=10, **_):
    at = places.set_index("id").loc[calls["node"], ["north_m", "east_m"]].to_numpy()
    labels = KMeans(clusters, n_init=4, random_state=SEED).fit_predict(at)
    return around_centres(zones, places, calls, labels)


def dbscan(zones, places, calls, metres=90, share=0.008, **_):
    at = places.set_index("id").loc[calls["node"], ["north_m", "east_m"]].to_numpy()
    labels = DBSCAN(eps=metres, min_samples=int(share * len(at))).fit_predict(at)
    return around_centres(zones, places, calls, labels)


def random_forest(zones, counts, number_of_days, leaf=6, **_):
    table = zones.table
    zone, weekend, hour = (index.ravel() for index in np.indices(counts.shape))
    features = np.column_stack([
        table["north"].to_numpy()[zone], table["east"].to_numpy()[zone], table["places"].to_numpy()[zone],
        weekend, np.sin(2 * np.pi * hour / 24), np.cos(2 * np.pi * hour / 24), hour,
    ])
    rate = (counts / number_of_days[None, :, None]).ravel()
    forest = RandomForestRegressor(300, min_samples_leaf=leaf, max_features=0.6, n_jobs=4, random_state=SEED)
    forest.fit(features, rate, sample_weight=number_of_days[weekend])
    return forest.predict(features).reshape(counts.shape)


# The settings of each method are chosen on weeks 21-24 too, so that no method loses because of a bad setting.
METHODS = {
    "equal_everywhere": (equal_everywhere, [{}]),
    "plain_average": (plain_average, [{}]),
    "smoothed_average": (smoothed_average, [{"metres": m, "hours": h} for m in (40, 70, 100, 150, 250) for h in (0.7, 1.5, 2.5, 3.5, 5)]),
    "k_means": (k_means, [{"clusters": k} for k in (5, 10, 20, 40, 80, 160)]),
    "dbscan": (dbscan, [{"metres": m, "share": s} for m in (25, 40, 60, 90, 130) for s in (0.001, 0.002, 0.004, 0.008, 0.016)]),
    "random_forest": (random_forest, [{"leaf": leaf} for leaf in (2, 3, 6, 12, 25)]),
}


def surprise(rate, counts, number_of_days):
    """How badly the prediction fits the calls that came: Poisson deviance per call. Lower is better."""
    expected = rate * number_of_days[None, :, None]
    ratio = np.where(counts > 0, counts / expected, 1)
    return float(2 * (counts * np.log(ratio) - counts + expected).sum() / counts.sum())


def main():
    places = load_places()
    zones = Zones(places)
    calls = simulate_calls(places, len(TRAIN_DAYS) + len(CHOOSE_DAYS) + len(TEST_DAYS), SEED)
    counts, number_of_days = zones.counts(calls, TRAIN_DAYS)
    choose, test = zones.counts(calls, CHOOSE_DAYS), zones.counts(calls, TEST_DAYS)
    learned = {"zones": zones, "places": places, "calls": calls[calls["day"].isin(TRAIN_DAYS)],
               "counts": counts, "number_of_days": number_of_days}
    print(f"{len(places)} places in {len(zones.names)} zones of {CELL_M} m, {int(counts.sum()):,} calls to learn from\n")

    results, rates = [], {}
    for name, (method, settings) in METHODS.items():
        tried = []
        for setting in settings:
            rate = with_city_total(method(**learned, **setting), counts, number_of_days)
            tried.append((surprise(rate, *choose), setting, rate))
        score, setting, rates[name] = min(tried, key=lambda item: item[0])
        results.append({"method": name, "setting": setting, "choose": round(score, 4), "test": round(surprise(rates[name], *test), 4)})
    best = min(results, key=lambda result: result["choose"])["method"]
    for result in results:
        print(f"{result['method']:<18}{result['choose']:>8.3f}{result['test']:>8.3f}  {result['setting']}{'  <- used' if result['method'] == best else ''}")

    rate = rates[best]
    demand = {
        "note": "Predicted from simulated calls only. There are no real call records.",
        "modelVersion": "simulated-demand-v1", "chosenMethod": best, "score": "Poisson deviance per call, lower is better",
        "results": results, "calls": int(counts.sum()), "zoneMeters": CELL_M,
        "zones": [
            {"id": name, "position": [round(row.lat, 6), round(row.lon, 6)],
             "nodeIds": places.loc[places["zone"] == name, "id"].tolist(),
             "weekday": rate[i, 0].round(4).tolist(), "weekend": rate[i, 1].round(4).tolist()}
            for i, (name, row) in enumerate(zones.table.iterrows())
        ],
    }
    OUTPUT.mkdir(exist_ok=True)
    DEMAND_FILE.write_text(json.dumps(demand, separators=(",", ":")), encoding="utf-8")
    later = calls[calls["day"] >= CHOOSE_DAYS.start]
    saved = {
        "note": "Simulated calls that no model has learned from. Each call: second of the day, place, type (position in the list), severity.",
        "types": TYPES, "chooseDays": [CHOOSE_DAYS.start, CHOOSE_DAYS.stop], "testDays": [TEST_DAYS.start, TEST_DAYS.stop],
        "days": [
            {"day": int(day), "dayType": "weekend" if day % 7 >= 5 else "weekday",
             "calls": [[int(c.second), c.node, TYPES.index(c.type), int(c.severity)] for c in rows.itertuples()]}
            for day, rows in later.groupby("day")
        ],
    }
    (OUTPUT / "calls.json").write_text(json.dumps(saved, separators=(",", ":")), encoding="utf-8")
    print("\nSaved backend/data/demand.json and output/calls.json. These scores describe simulated calls only.")


if __name__ == "__main__":
    main()
