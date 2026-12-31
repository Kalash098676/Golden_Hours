"""Tests the demand model on past call records of a hospital, against simple baselines.

Run: python evaluate_calls.py real/calls.csv
     python evaluate_calls.py --make-fake real/FAKE-calls.csv     (made-up calls, to try it)

The file has the columns time,lat,lon and, if you like, type and severity. time is Indian time: 2026-01-31 14:05.
Any other column stops the program, because names and phone numbers do not belong here. Nothing leaves this computer,
nothing is saved, and messages name only rows, never what is in them. Keep the file in ml/real/, which Git ignores.
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

from demand_model import METRES_PER_LAT, METRES_PER_LON, TYPES, load_places, simulate_calls
from train_demand import DEMAND_FILE, METHODS, Zones, surprise, with_city_total

NEEDED = ["time", "lat", "lon"]
OPTIONAL = ["type", "severity"]
NEAR_ROAD_M = 300  # like the server: farther from every road is outside our map
MAX_WRONG = 0.05  # more wrong rows than this, and the file itself is probably wrong
MIN_WEEKS = 12  # whole weeks: the last 4 are the test, the 4 before choose the settings, the rest teach
MIN_TEST_CALLS = 100  # a guess: with fewer, luck decides
HELD_WEEKS = 4
RESAMPLES = 1000
SEED = 7
MODEL = "random_forest"  # the demand model that the server uses
BASELINES = ["equal_everywhere", "plain_average"]


class BadFile(Exception):
    """The file cannot be used. The text never repeats its contents."""


def read_calls(path, places, now=None):
    """Checks every row. Returns the good calls inside our map, and how many rows were left out and why."""
    now = now or pd.Timestamp.now("Asia/Kolkata").tz_localize(None)
    try:
        table = pd.read_csv(path, dtype=str, keep_default_na=False, encoding="utf-8-sig")
    except (UnicodeDecodeError, pd.errors.ParserError, pd.errors.EmptyDataError):
        raise BadFile("This is not a CSV file in UTF-8 with commas and one row for each call.") from None
    table.columns = [str(name).strip().lower() for name in table.columns]
    missing = [name for name in NEEDED if name not in table.columns]
    extra = sum(name not in NEEDED + OPTIONAL for name in table.columns)
    if missing:
        raise BadFile(f"These columns are missing: {', '.join(missing)}")
    if extra or table.columns.duplicated().any():
        raise BadFile(f"Only the columns {', '.join(NEEDED + OPTIONAL)} are allowed, each once. Delete the others ({extra}), they may hold patient data.")
    if table.empty:
        raise BadFile("The file has no calls.")

    time = pd.to_datetime(table["time"].str.strip().str.replace("T", " "), format="%Y-%m-%d %H:%M", errors="coerce")
    time = time.fillna(pd.to_datetime(table["time"].str.strip().str.replace("T", " "), format="%Y-%m-%d %H:%M:%S", errors="coerce"))
    lat, lon = (pd.to_numeric(table[name], errors="coerce") for name in ("lat", "lon"))
    wrong = {
        "time is not like 2026-01-31 14:05": time.isna(),
        "time is in the future": time > now,
        "lat or lon is not a place on earth": ~(lat.between(-90, 90) & lon.between(-180, 180)),
    }
    if "type" in table:
        wrong[f"type is not one of {', '.join(TYPES)}"] = ~table["type"].str.strip().isin(TYPES + [""])
    if "severity" in table:
        wrong["severity is not 1, 2 or 3"] = ~table["severity"].str.strip().isin(["1", "2", "3", ""])
    bad = np.logical_or.reduce([test.to_numpy() for test in wrong.values()])
    problems = [f"{reason}: {int(test.sum())} rows, first in line {int(np.argmax(test.to_numpy())) + 2}" for reason, test in wrong.items() if test.any()]
    if bad.mean() > MAX_WRONG:
        raise BadFile("Too many rows are wrong. Correct the file first.\n- " + "\n- ".join(problems))

    calls = pd.DataFrame({"time": time, "lat": lat, "lon": lon})[~bad]
    # The same minute and the same 10 metres: one call that was written down twice.
    doubled = calls.assign(lat=calls["lat"].round(4), lon=calls["lon"].round(4), time=calls["time"].dt.floor("min")).duplicated()
    calls = calls[~doubled]
    north, east = ((places[name] * scale).to_numpy() for name, scale in (("lat", METRES_PER_LAT), ("lon", METRES_PER_LON)))
    nearest, metres = [], []
    for row in calls.itertuples():
        distance = np.hypot(north - row.lat * METRES_PER_LAT, east - row.lon * METRES_PER_LON)
        nearest.append(int(distance.argmin()))
        metres.append(float(distance.min()))
    inside = np.array(metres, dtype=float) <= NEAR_ROAD_M
    calls = calls.assign(node=places["id"].to_numpy()[nearest], zone=places["zone"].to_numpy()[nearest])[inside].sort_values("time")
    return calls, {"rows": len(table), "wrong": int(bad.sum()), "problems": problems, "doubled": int(doubled.sum()), "outside": int((~inside).sum()), "used": len(calls)}


def split_weeks(calls):
    """Numbers the days from the first whole week on, and splits them by time. Later weeks never teach."""
    first, last = calls["time"].min().normalize(), calls["time"].max().normalize()
    monday = first + pd.Timedelta(days=(7 - first.day_of_week) % 7)
    weeks = ((last - monday).days + (last.day_of_week == 6)) // 7
    if weeks < MIN_WEEKS:
        raise BadFile(f"The file has {max(0, weeks)} whole weeks inside our map. At least {MIN_WEEKS} are needed.")
    calls = calls.assign(day=(calls["time"].dt.normalize() - monday).dt.days, second=calls["time"].dt.hour * 3600 + calls["time"].dt.minute * 60)
    days = weeks * 7
    held = HELD_WEEKS * 7
    calls = calls[calls["day"].between(0, days - 1)]
    empty_days = days - calls["day"].nunique()
    return calls, range(0, days - 2 * held), range(days - 2 * held, days - held), range(days - held, days), empty_days


def deviance_by_day(rate, zones, calls, days):
    """How badly each test day fits: the same score as in the training, day by day, so that luck can be measured."""
    result = []
    for day in days:
        counts, number = zones.counts(calls, range(day, day + 1))
        expected = rate * number[None, :, None]
        ratio = np.divide(counts, expected, out=np.ones_like(expected), where=counts > 0)
        result.append(2 * float((counts * np.log(ratio) - counts + expected).sum()))
    return np.array(result)


def evaluate(calls, places):
    """Every method learns from the same early weeks. The last weeks decide."""
    zones = Zones(places)
    calls, teach, choose, test, empty_days = split_weeks(calls)
    counts, days = zones.counts(calls, teach)
    in_test = int(calls["day"].isin(test).sum())
    if in_test < MIN_TEST_CALLS or counts.sum() == 0:
        raise BadFile(f"The last {HELD_WEEKS} weeks have {in_test} calls inside our map. At least {MIN_TEST_CALLS} are needed.")
    # An hour without any call would make every later call there infinitely surprising.
    padded = counts + 0.5 / len(zones.names)
    learned = {"zones": zones, "places": places, "calls": calls[calls["day"].isin(teach)], "counts": counts, "number_of_days": days}
    rates = {}
    for name in [*BASELINES, MODEL]:
        method, settings = METHODS[name]
        tried = [with_city_total(method(**learned, **setting) + 1e-9, padded, days) for setting in settings]
        rates[name] = min(tried, key=lambda rate: surprise(rate, *zones.counts(calls, choose)))
    # What the server uses today. It learned from simulated calls only, so it gets only the right number of calls.
    saved = {zone["id"]: zone for zone in json.loads(DEMAND_FILE.read_text(encoding="utf-8"))["zones"]}
    simulated = np.array([[saved[name]["weekday"], saved[name]["weekend"]] for name in zones.names])
    rates["trained_on_simulated_calls"] = with_city_total(simulated + 1e-9, padded, days)

    by_day = {name: deviance_by_day(rate, zones, calls, test) for name, rate in rates.items()}
    baseline = min(BASELINES, key=lambda name: by_day[name].sum())
    rng = np.random.default_rng(SEED)
    picks = rng.integers(0, len(test), (RESAMPLES, len(test)))
    verdicts = {}
    for name in (MODEL, "trained_on_simulated_calls"):
        gains = (by_day[baseline] - by_day[name])[picks].sum(axis=1) / in_test
        low, high = np.quantile(gains, [0.025, 0.975])
        verdicts[name] = {"low": float(low), "high": float(high), "verdict": "better" if low > 0 else "worse" if high < 0 else "cannot tell"}
    return {
        "teach": int(counts.sum()), "test": in_test, "test_days": len(test), "empty_days": int(empty_days), "baseline": baseline,
        "scores": {name: float(values.sum() / in_test) for name, values in by_day.items()}, "verdicts": verdicts,
    }


def report(name, info, result):
    lines = [f"{info['used']} of {info['rows']} rows used. Left out: {info['wrong']} wrong, {info['doubled']} written twice, {info['outside']} outside our map."]
    lines += [f"- {problem}" for problem in info["problems"]]
    if result["empty_days"]:
        lines.append(f"{result['empty_days']} days have no call at all. Check whether records are missing.")
    lines.append(f"\nLearned from {result['teach']} calls, tested on {result['test']} later ones ({result['test_days']} days). Error for each call, lower is better:")
    lines += [f"  {method:<28}{score:.3f}" for method, score in sorted(result["scores"].items(), key=lambda item: item[1])]
    lines.append(f"\nAgainst the best simple baseline ({result['baseline']}):")
    lines += [f"  {method:<28}{v['verdict']}  (95% range of the gain: {v['low']:+.3f} to {v['high']:+.3f})" for method, v in result["verdicts"].items()]
    lines.append("\nThis is about where and when calls come, not about time saved. The server still uses the simulated model.")
    if "FAKE" in Path(name).name.upper():
        lines.append("FAKE CALLS: this says nothing about any real place.")
    return "\n".join(lines)


def make_fake(path, places, weeks=16):
    """Made-up calls in the format of a hospital, to try the program."""
    calls = simulate_calls(places, weeks * 7, SEED).merge(places[["id", "lat", "lon"]], left_on="node", right_on="id")
    time = pd.Timestamp("2026-01-05") + pd.to_timedelta(calls["day"], unit="D") + pd.to_timedelta(calls["second"], unit="s")
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    pd.DataFrame({"time": time.dt.strftime("%Y-%m-%d %H:%M"), "lat": calls["lat"], "lon": calls["lon"], "type": calls["type"], "severity": calls["severity"]}).to_csv(path, index=False)


def main(arguments):
    places = load_places()
    if len(arguments) == 2 and arguments[0] == "--make-fake":
        if "FAKE" not in Path(arguments[1]).name.upper():
            raise BadFile("The name of a made-up file must contain FAKE.")
        make_fake(arguments[1], places)
        print("Made a file with FAKE calls.")
        return
    if len(arguments) != 1:
        raise BadFile(__doc__)
    try:
        calls, info = read_calls(arguments[0], places)
    except OSError:
        raise BadFile("This file cannot be opened.") from None
    print(report(arguments[0], info, evaluate(calls, places)))


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except BadFile as problem:
        sys.exit(str(problem))
