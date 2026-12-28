"""Compares three ways to predict traffic and exports the best one.

Run: python train.py    (after generate_data.py)

We predict the SLOWDOWN: travel time divided by free-flow time. 1.0 means an
empty road and 2.0 means the trip takes twice as long. This puts long and short
roads on the same scale.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.compose import make_column_transformer
from sklearn.ensemble import RandomForestRegressor
from sklearn.linear_model import LinearRegression
from sklearn.metrics import mean_absolute_error, root_mean_squared_error
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder, OrdinalEncoder, StandardScaler

from traffic_model import SENSITIVITY, load_segments

FOLDER = Path(__file__).parent
MODEL_VERSION = "simulated-v1"
SEED = 42

# Split by time, never at random: a real forecast only knows the past.
TRAIN_DAYS = range(0, 42)  # weeks 1-6: learn
CHOOSE_DAYS = range(42, 49)  # week 7: pick the best model
TEST_DAYS = range(49, 56)  # week 8: final score, used once

CATEGORIES = ["road_type", "hour", "is_weekend"]
NUMBERS = ["speed_kmh", "length_m", "lat", "lon"]
FEATURES = CATEGORIES + NUMBERS


class HistoricalAverage:
    """Baseline: the average seen before for this segment, hour and day type."""

    def fit(self, rows, slowdown):
        rows = rows.assign(slowdown=slowdown)
        self.by_segment = rows.groupby(["edge_id", "hour", "is_weekend"])["slowdown"].mean()
        self.by_road_type = rows.groupby(["road_type", "hour", "is_weekend"])["slowdown"].mean()
        self.overall = rows["slowdown"].mean()
        return self

    def predict(self, rows):
        def look_up(averages, keys):
            return averages.reindex(pd.MultiIndex.from_frame(rows[keys])).to_numpy()

        own = look_up(self.by_segment, ["edge_id", "hour", "is_weekend"])
        # Never measured at this hour? Use similar roads instead.
        similar = look_up(self.by_road_type, ["road_type", "hour", "is_weekend"])
        result = np.where(np.isnan(own), similar, own)
        return np.where(np.isnan(result), self.overall, result)


def make_models():
    linear = make_pipeline(
        make_column_transformer(
            (OneHotEncoder(handle_unknown="ignore"), CATEGORIES),
            (StandardScaler(), NUMBERS),
        ),
        LinearRegression(),
    )
    forest = make_pipeline(
        make_column_transformer(
            (OrdinalEncoder(categories=[list(SENSITIVITY)]), ["road_type"]),
            remainder="passthrough",
        ),
        RandomForestRegressor(
            n_estimators=60,
            min_samples_leaf=20,  # each leaf averages many rows, which smooths noise
            max_samples=0.3,
            max_features=0.7,
            n_jobs=4,
            random_state=SEED,
        ),
    )
    return {"historical_average": HistoricalAverage(), "linear_regression": linear, "random_forest": forest}


def load_rows():
    segments = load_segments()
    rows = pd.read_csv(FOLDER / "data" / "traffic.csv.gz")
    rows = rows.merge(segments, on="edge_id", validate="many_to_one")
    rows["is_weekend"] = (rows["day"] % 7 >= 5).astype(int)
    rows["slowdown"] = rows["travel_time_s"] / rows["free_flow_s"]
    return segments, rows


def pick(rows, days):
    return rows[rows["day"].isin(days)]


def score(model, rows):
    predicted = model.predict(rows if isinstance(model, HistoricalAverage) else rows[FEATURES])
    return {
        "mae": round(float(mean_absolute_error(rows["slowdown"], predicted)), 4),
        "rmse": round(float(root_mean_squared_error(rows["slowdown"], predicted)), 4),
        "maeSeconds": round(float(mean_absolute_error(rows["travel_time_s"], predicted * rows["free_flow_s"])), 3),
    }


def predict_all(model, segments):
    """Every segment x 24 hours x weekday/weekend."""
    grid = segments.merge(pd.DataFrame({"hour": range(24)}), how="cross")
    grid = grid.merge(pd.DataFrame({"is_weekend": [0, 1]}), how="cross")
    grid["slowdown"] = model.predict(grid if isinstance(model, HistoricalAverage) else grid[FEATURES])
    table = grid.pivot(index="edge_id", columns=["is_weekend", "hour"], values="slowdown").round(3)
    return [
        {"edgeId": edge_id, "weekday": table.loc[edge_id, 0].tolist(), "weekend": table.loc[edge_id, 1].tolist()}
        for edge_id in segments["edge_id"]
    ]


def main():
    segments, rows = load_rows()
    train, choose, test = (pick(rows, days) for days in (TRAIN_DAYS, CHOOSE_DAYS, TEST_DAYS))
    print(f"Rows: train {len(train):,}, choose {len(choose):,}, test {len(test):,}\n")

    models = make_models()
    results = []
    for name, model in models.items():
        model.fit(train if isinstance(model, HistoricalAverage) else train[FEATURES], train["slowdown"])
        results.append({"model": name, "choose": score(model, choose), "test": score(model, test)})

    # Choosing on week 7 keeps the week 8 score honest.
    best = min(results, key=lambda result: result["choose"]["mae"])["model"]

    print(f"{'Slowdown error on week 8':<26}{'MAE':>8}{'RMSE':>8}{'MAE (s)':>10}")
    for result in results:
        mark = "  <- exported" if result["model"] == best else ""
        s = result["test"]
        print(f"{result['model']:<26}{s['mae']:>8.3f}{s['rmse']:>8.3f}{s['maeSeconds']:>10.2f}{mark}")
    print("\nThese scores only describe simulated data. They say nothing about real traffic.")

    output = {
        "modelVersion": MODEL_VERSION,
        "note": "Trained and tested on simulated traffic only.",
        "chosenModel": best,
        "results": results,
        "segments": predict_all(models[best], segments),
    }
    (FOLDER / "output").mkdir(exist_ok=True)
    path = FOLDER / "output" / "predictions.json"
    path.write_text(json.dumps(output, separators=(",", ":")), encoding="utf-8")
    print(f"Saved predictions for {len(output['segments']):,} segments to output/{path.name}")


if __name__ == "__main__":
    main()
