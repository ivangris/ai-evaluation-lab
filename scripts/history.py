"""Extend EP311 coverage back to its first full published calendar month.

Run after refresh_cities.py. The first available EP311 row is March 11,
2025, so March is omitted. History ends just before the common city window.
Service indexes are local to each file. Join the two series by source label.
"""

import argparse
import gzip
import json
from collections import Counter
from datetime import date, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory

from check_city_data import require, verify_city
from cities import elpaso
from refresh_cities import aggregate

ROOT = Path(__file__).resolve().parents[1] / "city/public"
FIRST = date(2025, 4, 1)
DAY = timedelta(days=1)
CITY = "elpaso"
NAME = CITY + ".bin"


def published_counts(start, stop):
    """Independent ArcGIS aggregation with the same local, half-open boundaries."""
    query = (
        f"{elpaso._SERVICES} AND created_at >= TIMESTAMP '{start} 00:00:00' "
        f"AND created_at < TIMESTAMP '{stop} 00:00:00'"
    )
    result = elpaso._query(
        where=query,
        groupByFieldsForStatistics="status",
        outStatistics=json.dumps([{
            "statisticType": "count", "onStatisticField": "OBJECTID",
            "outStatisticFieldName": "n",
        }]),
        returnGeometry="false",
    )
    require(not result.get("exceededTransferLimit"), "Truncated EP311 status totals")
    counts = Counter()
    for feature in result["features"]:
        row = feature["attributes"]
        counts[elpaso._STATES.get(row["status"], "other")] += row["n"]
    return counts


def checked_rows(stop):
    # Bound memory even as the number of available years grows.
    cursor = FIRST
    while cursor < stop:
        until = min(stop, cursor + 180 * DAY)
        observed = Counter()
        for row in elpaso.rows(CITY, cursor, until - DAY):
            observed[row[4]] += 1
            yield row
        require(observed == published_counts(cursor, until),
                f"EP311 source totals changed between {cursor} and {until - DAY}")
        cursor = until


def check(folder, current, stop):
    previous = json.loads(gzip.decompress((folder / NAME).read_bytes()))
    require(current["city"] == CITY and current["start"] == str(stop),
            "EP311 active window does not match the manifest")
    require(previous["grid"] == current["grid"], "EP311 grid changed between periods")
    verify_city(folder, CITY, FIRST, previous["count"], raw=False, days=(stop - FIRST).days)
    recent_groups = dict(current["types"])
    for label, group in previous["types"]:
        require(recent_groups.get(label, group) == group, "Inconsistent EP311 group: " + label)
    print(f"EP311 history covers {FIRST} through {stop - DAY} inclusive "
          f"({len(previous['days'])} days). Active data starts {stop}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Check existing history offline")
    args = parser.parse_args()
    data = ROOT / "data"
    folder = ROOT / "context"
    stop = date.fromisoformat(json.loads((data / "manifest.json").read_bytes())["start"])
    require(stop > FIRST, "Invalid EP311 history window")
    current = json.loads(gzip.decompress((data / NAME).read_bytes()))
    if args.check:
        check(folder, current, stop)
        return

    previous = aggregate(CITY, checked_rows(stop), FIRST, period=(stop - FIRST).days)
    folder.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=folder) as scratch:
        stage = Path(scratch)
        raw = json.dumps(previous, separators=(",", ":")).encode()
        (stage / NAME).write_bytes(gzip.compress(raw, compresslevel=6, mtime=0))
        check(stage, current, stop)
        (stage / NAME).replace(folder / NAME)


if __name__ == "__main__":
    main()
