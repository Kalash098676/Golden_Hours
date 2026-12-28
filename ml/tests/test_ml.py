"""Run from the ml folder: python -m unittest discover tests"""

import sys
import unittest
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).parent.parent))

from generate_data import generate  # noqa: E402
from traffic_model import busyness, load_segments  # noqa: E402
from train import CHOOSE_DAYS, TEST_DAYS, TRAIN_DAYS, HistoricalAverage, predict_all  # noqa: E402


class TrafficTests(unittest.TestCase):
    def test_rush_hour_is_busier_than_night_and_weekend_mornings(self):
        self.assertGreater(busyness(18, False), 5 * busyness(3, False))
        self.assertGreater(busyness(9, False), busyness(9, True))

    def test_same_seed_gives_same_data(self):
        segments = load_segments().head(200)
        first = generate(segments, days=2, seed=1)
        pd.testing.assert_frame_equal(first, generate(segments, days=2, seed=1))
        self.assertFalse(first.equals(generate(segments, days=2, seed=2)))
        self.assertTrue((first["travel_time_s"] > 0).all())


class ModelTests(unittest.TestCase):
    def test_later_days_are_never_used_for_training(self):
        self.assertLess(max(TRAIN_DAYS), min(CHOOSE_DAYS))
        self.assertLess(max(CHOOSE_DAYS), min(TEST_DAYS))

    def test_baseline_uses_own_average_then_similar_roads_then_overall(self):
        rows = pd.DataFrame(
            {"edge_id": ["a", "a", "b"], "road_type": "primary", "hour": 9, "is_weekend": 0}
        )
        model = HistoricalAverage().fit(rows, pd.Series([1.0, 2.0, 3.0]))
        ask = pd.DataFrame(
            {"edge_id": ["a", "new", "a"], "road_type": "primary", "hour": [9, 9, 3], "is_weekend": 0}
        )
        self.assertEqual(model.predict(ask).tolist(), [1.5, 2.0, 2.0])

    def test_export_has_every_segment_and_hour_in_order(self):
        class HourModel(HistoricalAverage):
            def predict(self, rows):
                return rows["hour"] + 100 * rows["is_weekend"]

        segments = load_segments().head(5)
        exported = predict_all(HourModel(), segments)
        self.assertEqual([row["edgeId"] for row in exported], segments["edge_id"].tolist())
        self.assertEqual(exported[0]["weekday"], list(range(24)))
        self.assertEqual(exported[0]["weekend"], [100 + hour for hour in range(24)])


if __name__ == "__main__":
    unittest.main()
