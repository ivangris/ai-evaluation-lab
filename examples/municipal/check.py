"""Validate the bundled exercise. --live independently re-queries the DC aggregate."""

import argparse
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

BASE = Path(__file__).resolve().parent
LAYER = "https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/ServiceRequests/FeatureServer/18"
EXPECTED = {
    "Standard": 439847,
    "Urgent": 310,
    "Emergency": 108,
    "High": 291,
    "Medium": 24,
    "": 20,
}


def read_csv(name, columns):
    with (BASE / name).open(encoding="utf-8", newline="") as source:
        reader = csv.DictReader(source)
        if reader.fieldnames != columns:
            raise ValueError(f"Unexpected columns in {name}")
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"Malformed row {reader.line_num} in {name}")
            yield row


def validate():
    groups = {}
    totals = Counter()
    priorities = defaultdict(set)
    for row in read_csv("priorities.csv", ["category", "priority", "count"]):
        category, priority, count = row["category"], row["priority"], int(row["count"])
        key = (category, priority)
        if not category.strip() or key in groups or count <= 0:
            raise ValueError(f"Invalid category and priority group {key!r}")
        groups[key] = count
        totals[priority] += count
        if priority:
            priorities[category].add(priority)
    if totals != EXPECTED or len(groups) != 225 or len(priorities) != 124:
        raise ValueError("Unexpected totals or group counts for this DC snapshot")
    if sum(len(values) > 1 for values in priorities.values()) != 52:
        raise ValueError("Unexpected count of categories with multiple priority values")

    seen = set()
    columns = ["id", "text", "split", "urgent", "rationale"]
    for i, row in enumerate(read_csv("requests.csv", columns), start=1):
        normalized = " ".join(row["text"].casefold().split())
        if row["text"] not in priorities or normalized in seen:
            raise ValueError(f"Unknown or repeated category at position {i}")
        if row["urgent"] or row["rationale"]:
            raise ValueError("The distributed annotation exercise must remain unlabeled")
        if row["id"] != f"DC-{i:03d}" or row["split"] != ("dev" if i <= 16 else "test"):
            raise ValueError(f"Unexpected ID or split at position {i}")
        seen.add(normalized)
    if len(seen) != 24:
        raise ValueError("Expected 24 service categories")
    print(f"Checked {sum(totals.values()):,} source rows in {len(groups)} groups and 24 unlabeled categories.")
    return groups


def query(**params):
    url = LAYER + "/query?" + urlencode(
        {"f": "json", "returnGeometry": "false", "where": "1=1", **params}
    )
    with urlopen(url, timeout=60) as response:
        data = json.load(response)
    if "error" in data or data.get("exceededTransferLimit"):
        raise ValueError("DC query failed or returned truncated results")
    return data


def compare_live(snapshot):
    grouped = query(
        groupByFieldsForStatistics="SERVICECODEDESCRIPTION,PRIORITY",
        outStatistics=json.dumps(
            [{"statisticType": "count", "onStatisticField": "OBJECTID", "outStatisticFieldName": "requests"}],
            separators=(",", ":"),
        ),
    )
    live = {}
    for feature in grouped["features"]:
        row = {name.upper(): value for name, value in feature["attributes"].items()}
        key = (row["SERVICECODEDESCRIPTION"], row["PRIORITY"] or "")
        live[key] = row["REQUESTS"]
    count = query(returnCountOnly="true")["count"]
    if len(live) != len(grouped["features"]) or live != snapshot or count != sum(snapshot.values()):
        raise ValueError("The current DC layer differs from the published snapshot. Inspect before updating.")
    print(f"All {len(live)} groups and the independent source count match the DC service.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Compare counts to the city's public API")
    args = parser.parse_args()
    snapshot = validate()
    if args.live:
        compare_live(snapshot)
