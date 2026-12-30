import sys
import unittest
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent.parent))

from demand_model import CALLS_PER_DAY, load_places, simulate_calls, true_rates  # noqa: E402
from train_demand import (  # noqa: E402
    CHOOSE_DAYS, METHODS, TEST_DAYS, TRAIN_DAYS, Zones, surprise, with_city_total,
)


class DemandTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.places = load_places()
        cls.zones = Zones(cls.places)
        cls.calls = simulate_calls(cls.places, 14, 1)

    def test_rates_add_up_to_a_day_and_are_never_negative(self):
        for weekend in (False, True):
            rates = true_rates(self.places, weekend)
            self.assertAlmostEqual(rates.sum(), CALLS_PER_DAY)
            self.assertTrue((rates > 0).all())

    def test_same_seed_gives_same_calls_in_order_of_time(self):
        self.assertTrue(self.calls.equals(simulate_calls(self.places, 14, 1)))
        self.assertFalse(self.calls.equals(simulate_calls(self.places, 14, 2)))
        for _, day in self.calls.groupby("day"):
            self.assertTrue(day["second"].is_monotonic_increasing)
            self.assertLess(day["second"].max(), 24 * 3600)

    def test_weeks_never_overlap(self):
        self.assertLess(max(TRAIN_DAYS), min(CHOOSE_DAYS))
        self.assertLess(max(CHOOSE_DAYS), min(TEST_DAYS))
        self.assertTrue(all(len(days) % 7 == 0 and days.start % 7 == 0 for days in (TRAIN_DAYS, CHOOSE_DAYS, TEST_DAYS)))

    def test_every_method_predicts_the_same_number_of_calls_per_hour(self):
        counts, number_of_days = self.zones.counts(self.calls, range(14))
        self.assertEqual(number_of_days.tolist(), [10, 4])
        learned = {"zones": self.zones, "places": self.places, "calls": self.calls, "counts": counts, "number_of_days": number_of_days}
        city = counts.sum(axis=0) / number_of_days[:, None]
        for name, (method, settings) in METHODS.items():
            rate = with_city_total(method(**learned, **settings[0]), counts, number_of_days)
            self.assertTrue(np.allclose(rate.sum(axis=0), city), name)
            self.assertTrue((rate >= 0).all(), name)

    def test_the_hidden_truth_scores_better_than_equal_everywhere(self):
        counts, number_of_days = self.zones.counts(self.calls, range(14))
        groups = self.places.groupby("zone").indices
        truth = np.stack([np.stack([true_rates(self.places, w)[groups[n]].sum(axis=0) for w in (False, True)]) for n in self.zones.names])
        equal = with_city_total(METHODS["equal_everywhere"][0](zones=self.zones, counts=counts), counts, number_of_days)
        self.assertLess(surprise(truth, counts, number_of_days), surprise(equal, counts, number_of_days))


if __name__ == "__main__":
    unittest.main()
