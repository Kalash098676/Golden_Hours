"""Past call records from a CSV file. All calls and names here are made up."""

import sys
import tempfile
import unittest
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parent.parent))

from demand_model import load_places  # noqa: E402
from evaluate_calls import MODEL, BadFile, evaluate, make_fake, read_calls, report, split_weeks  # noqa: E402

NOW = pd.Timestamp("2026-12-31 12:00")
GOOD = "2026-12-01 08:30,12.9784,77.6408"


class EvaluateCallsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.places = load_places()
        cls.folder = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.folder.cleanup)
        cls.fake = Path(cls.folder.name) / "FAKE-calls.csv"
        make_fake(cls.fake, cls.places)

    def read(self, text):
        path = Path(self.folder.name) / "calls.csv"
        path.write_text(text, encoding="utf-8")
        return read_calls(path, self.places, NOW)

    def test_extra_columns_are_refused_and_never_repeated(self):
        for header, row in (("time,lat,lon,Patient Name", f"{GOOD},Fake Person"), ("time,lat,lon,9999912345", f"{GOOD},x")):
            with self.assertRaises(BadFile) as caught:
                self.read(f"{header}\n{row}\n")
            self.assertNotRegex(str(caught.exception).lower(), "patient name|fake person|99999")

    def test_wrong_files_say_what_to_do(self):
        for text in ("", "time,lat\n2026-12-01 08:30,12.9\n", "time,lat,lon\n", "\x00\x01"):
            with self.assertRaises(BadFile):
                self.read(text)

    def test_wrong_rows_are_left_out_with_their_line(self):
        rows = [f"2026-11-{day:02d} {hour:02d}:15,12.9784,77.6408,other,2" for day in range(1, 29) for hour in range(5)]
        rows += [f"{GOOD},other,2", f"{GOOD},other,2", "2026-12-02 09:00,13.5,77.6,other,1"]  # twice, and another city
        rows += ["01/12/2026 08:30,12.9784,77.6408,other,2", "2027-06-01 08:30,12.9784,77.6408,other,2", "2026-12-01 09:30,secret,77.6408,other,2", "2026-12-01 10:30,12.9784,77.6408,Mr Fake,2"]
        calls, info = self.read("time,lat,lon,type,severity\n" + "\n".join(rows))
        self.assertEqual((info["wrong"], info["doubled"], info["outside"], info["used"]), (4, 1, 1, 141))
        self.assertEqual(len(calls), 141)
        text = " ".join(info["problems"])
        self.assertIn("first in line 145", text)
        self.assertNotRegex(text, "Fake|secret")

    def test_a_file_with_many_wrong_rows_is_refused(self):
        with self.assertRaisesRegex(BadFile, "Too many rows"):
            self.read(f"time,lat,lon\n{GOOD}\n1 Dec,12.9784,77.6408\n")

    def test_later_weeks_never_teach(self):
        calls, _ = read_calls(self.fake, self.places, NOW)
        _, teach, choose, test, empty = split_weeks(calls)
        self.assertEqual((teach, choose, test, empty), (range(0, 56), range(56, 84), range(84, 112), 0))
        with self.assertRaisesRegex(BadFile, "whole weeks"):
            split_weeks(calls[calls["time"] < "2026-03-01"])

    def test_too_few_calls_give_no_verdict(self):
        calls, _ = read_calls(self.fake, self.places, NOW)
        with self.assertRaisesRegex(BadFile, "calls inside our map"):
            evaluate(calls.iloc[::100], self.places)

    def test_the_model_finds_a_pattern_that_is_there_and_none_that_is_not(self):
        calls, info = read_calls(self.fake, self.places, NOW)
        result = evaluate(calls, self.places)
        self.assertEqual(result["verdicts"][MODEL]["verdict"], "better")
        self.assertIn("FAKE CALLS", report(self.fake, info, result))
        rng = np.random.default_rng(1)
        chosen = self.places.iloc[rng.integers(0, len(self.places), len(calls))]
        anywhere = calls.assign(node=chosen["id"].to_numpy(), zone=chosen["zone"].to_numpy())
        verdicts = evaluate(anywhere, self.places)["verdicts"]
        self.assertNotEqual(verdicts[MODEL]["verdict"], "better")
        self.assertEqual(verdicts["trained_on_simulated_calls"]["verdict"], "worse")


if __name__ == "__main__":
    unittest.main()
