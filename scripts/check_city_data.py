"""Offline checks for the dashboard release. --raw also replays local source extracts."""

import argparse
import gzip
import json
import math
import re
from collections import Counter
from datetime import date, datetime, timedelta
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
DAYS = 180
STATES = ("closed", "open", "other")
TIMED = {"austin", "sf", "dc", "houston"}


def time_code(hours):
    # Calculate the bucket independently from the producer's list search.
    if type(hours) not in (int, float) or not math.isfinite(hours) or hours < 0:
        return -1
    if hours <= .25:
        return 0
    if hours <= .5:
        return 1
    if hours <= 48:
        return math.ceil(hours) + 1
    if hours <= 60*24:
        return math.ceil(hours/24) + 47
    return 108 + sum(hours > day*24 for day in (90, 180, 365))


# Independent copy of the release contract. Do not infer limits from the file under test.
BOUNDS = {
    "dc": (38.78, 39.01, -77.13, -76.90),
    "elpaso": (31.55, 32.08, -106.68, -106.10),
    "austin": (30.05, 30.60, -98.04, -97.41),
    "sf": (37.70, 37.85, -122.53, -122.33),
    "houston": (29.45, 30.20, -95.85, -95.00),
}
FAMILIES = {
    "Graffiti", "Lighting & signals", "Parking & vehicles", "Trees & parks",
    "Animals & pests", "Waste & cleaning", "Streets & sidewalks", "Water & drainage",
    "Noise", "Property & permits", "General & feedback", "Other services",
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def check_houston_export():
    from io import BytesIO
    from cities.houston import _parse

    header = (b"365 Case Number|Latitude|Longitude|Created Date Local|Incident Case Type|"
              b"State Code Name|Closed Date\r\n")
    record = b"TEST|29.7|-95.4|2026-04-15 09:00:00|Pothole|Resolved|2026-04-16 10:30:00\r\n"
    payload = header + record
    expected = {"2026-04-15": [["Pothole", 29.7, -95.4, "closed", 25.5]]}
    for tail in (b"", b"\x1a", header + record + b"\x1a"):
        data = payload + tail
        require(_parse(BytesIO(data), 2026, len(data)) == expected,
                "Houston export marker, deduplication or elapsed time changed")
    for tail, extra in ((b"x", 0), (b"\x1a\n" + record, 0), (b"\x1a", 10), (b"", 1)):
        data = payload + tail
        try:
            _parse(BytesIO(data), 2026, len(data) + extra)
        except ValueError:
            continue
        raise ValueError("Incomplete or malformed Houston export was accepted")


def check_method():
    # Exercise the producer on known rows. The file and source checks below
    # never call the producer to derive expected counts or positions.
    from refresh_cities import aggregate, family
    check_houston_export()

    examples = {
        "Pothole": "Streets & sidewalks",
        "Parking Enforcement": "Parking & vehicles",
        "Street and Sidewalk Cleaning": "Waste & cleaning",
        "Traffic Signal": "Lighting & signals",
        "Graffiti on City Property": "Graffiti",
        "General Request": "General & feedback",
        "Waste of Water": "Water & drainage",
        "Backyard and Pool Rentals": "Property & permits",
    }
    for service, expected in examples.items():
        require(family(service) == expected, f"Unexpected service group for {service}")

    start = date(2026, 1, 1)
    day = start.isoformat()
    rows = [
        ((start + timedelta(days=i)).isoformat(), "Pothole", 38.781, -77.129, "open", None)
        for i in range(DAYS)
    ]
    extra = [
        (day, "Pothole", 38.782, -77.128, "closed", 32.75),
        (day, "Pothole", 38.781, -77.129, "other", None),
        (day, "Pothole", None, None, "open", None),
        (day, "Pothole", 39.01, -77.129, "closed", 7),
    ]
    result = aggregate("dc", rows + extra, start)
    require(result["days"][0] == [0, -1, -1, 1, 1, 0, 0, 0, 0, 1, 1, 1],
            "Co-located requests, unlocated requests or status counts changed")
    require(result["count"] == DAYS + 4 and result["mapped"] == DAYS + 2,
            "Unmapped reports must still contribute to totals")
    require(result["durations"][0] == [0, 8, 1, 0, 34, 1] and not result["durations"][1],
            "Only closed requests should contribute to the duration histogram")
    from refresh_cities import duration_bucket
    for limit in (.25, .5, *range(1, 49), *(n*24 for n in range(3, 61)), 90*24, 180*24, 365*24):
        for sample in (limit-.0001, limit, limit+.0001):
            require(duration_bucket(sample) == time_code(sample), "Duration bin disagreement")
    for invalid in (None, -1, float("nan"), float("inf"), True):
        require(duration_bucket(invalid) == -1, "Invalid duration counted")
    invalid = [
        rows[1:],  # missing day
        [(d, s, None, None, state, h) for d, s, _, _, state, h in rows],
        rows + [("2025-12-31", *rows[0][1:])],
        rows + [(day, "Pothole", 38.8, -77.0, "unknown", None)],
        rows + [(*rows[0], "extra field")],
    ]
    for name in ("", "x" * 201, "a\nb", "<script>"):
        invalid.append(rows + [(day, name, *rows[0][2:])])
    for index, batch in enumerate(invalid):
        try:
            aggregate("dc", batch, start)
        except ValueError:
            continue
        raise ValueError(f"Invalid input fixture {index} was accepted")
    bad_labels = ("someone@example.org", "https://example.org/", "1234567890", "=1+2")
    for service in bad_labels:
        try:
            check_services("dc", [[service, "Other services"]])
        except ValueError:
            continue
        raise ValueError("Unsafe public label was accepted")
    print(f"Checked service groups, aggregation, map exclusions, {len(invalid)} invalid inputs "
          f"and {len(bad_labels)} unsafe labels.")


def check_services(city, types):
    require(type(types) is list and types, f"{city}: missing services")
    names = set()
    for pair in types:
        require(type(pair) is list and len(pair) == 2, f"{city}: unexpected service fields")
        service, family = pair
        require(type(service) is str and 0 < len(service) <= 200 and service == service.strip()
                and service not in names and service.isprintable()
                and not re.search(r"[<>@]|https?://|\d{6}|^[=+\-]", service, re.I),
                f"{city}: unsafe or duplicate service label")
        require(family in FAMILIES, f"{city}: unrecognized service group")
        names.add(service)


def geometry(city):
    south, north, west, east = BOUNDS[city]
    # Counts of 500 m cells per degree at the center latitude.
    vertical = 222.64
    horizontal = vertical * math.cos(math.radians((north + south) / 2))
    grid = (south + .5 / vertical, west + .5 / horizontal, 1 / vertical, 1 / horizontal)
    return grid, math.ceil((east - west) * horizontal), math.ceil((north - south) * vertical)


def source_counts(city):
    """Group source data by literal date, service, map position and status."""
    south, north, west, east = BOUNDS[city]
    _, _, dy, dx = geometry(city)[0]
    records = json.loads((ROOT / f"output/raw-{city}.json").read_bytes())
    counts = Counter()
    times = Counter()
    for day, service, lat, lon, state, hours in records:
        x = y = -1
        if lat is not None and lon is not None and south <= lat < north and west <= lon < east:
            x, y = math.floor((lon - west) / dx), math.floor((lat - south) / dy)
        counts[day, service, x, y, state] += 1
        if state == "closed" and city in TIMED:
            times[day, service, time_code(hours)] += 1
    return counts, times


def verify_city(folder, city, start, total, raw, days=DAYS):
    with gzip.open(folder / f"{city}.bin", "rt", encoding="utf-8") as f:
        data = json.load(f)
    fields = {"city", "start", "count", "mapped", "types", "grid", "days"}
    if city == "elpaso":
        fields.add("districts")
        require(len(data.get("districts", [])) == days, "Missing El Paso district assignments")
    if city in TIMED:
        fields.add("durations")
        require(len(data.get("durations", [])) == days, "Missing duration histograms")
    require(set(data) == fields,
            f"{city}: unexpected public fields")
    require(data["city"] == city and data["start"] == start.isoformat(),
            f"{city}: city or date mismatch")
    require(type(data["days"]) is list and len(data["days"]) == days, f"{city}: incomplete window")
    require(all(type(n) is int for n in (total, data["count"], data["mapped"])),
            f"{city}: invalid totals")
    grid, width, height = geometry(city)
    require(len(data["grid"]) == 4 and all(
        math.isclose(a, b, rel_tol=0, abs_tol=1e-12) for a, b in zip(data["grid"], grid)
    ), f"{city}: unexpected map scale or origin")
    services = data["types"]
    check_services(city, services)
    expected, expected_times = source_counts(city) if raw else (None, None)
    statuses = [0, 0, 0]
    mapped = 0
    used = set()
    areas = Counter()
    measured = 0
    for offset, day in enumerate(data["days"]):
        stamp = (start + timedelta(days=offset)).isoformat()
        context = f"{city} {stamp}"
        require(type(day) is list and day and len(day) % 6 == 0
                and all(type(v) is int for v in day), f"{context}: malformed daily counts")
        previous = None
        closed_services = Counter()
        districts = data["districts"][offset] if city == "elpaso" else None
        if districts is not None:
            require(len(districts)*6 == len(day) and all(type(v) is int and 0<=v<=8 for v in districts),
                    f"{context}: invalid district index")
        for i in range(0, len(day), 6):
            service, x, y, *counts = day[i:i + 6]
            district = districts[i//6] if districts is not None else 0
            require(not district or x>=0, "Unmapped request attributed to district")
            areas[district] += sum(counts)
            key = service, x, y, district
            require(previous is None or previous < key, f"{context}: duplicate or unsorted cell")
            previous = key
            require(0 <= service < len(services), f"{context}: invalid service index")
            used.add(service)
            closed_services[service] += counts[0]
            require(min(counts) >= 0 and sum(counts) > 0, f"{context}: invalid counts")
            if (x, y) != (-1, -1):
                require(0 <= x < width and 0 <= y < height, f"{context}: invalid grid position")
                mapped += sum(counts)
            for j, count in enumerate(counts):
                statuses[j] += count
                if expected is not None and count:
                    key = stamp, services[service][0], x, y, STATES[j]
                    expected[key] -= count
                    require(expected[key] >= 0, f"{context}: raw status count mismatch")
                    if not expected[key]:
                        del expected[key]
        if city in TIMED:
            times = data["durations"][offset]
            require(type(times) is list and len(times) % 3 == 0 and all(type(v) is int for v in times),
                    f"{context}: malformed durations")
            previous = None
            for i in range(0, len(times), 3):
                service, bucket, cases = times[i:i+3]
                key = (service, bucket)
                require(previous is None or previous < key, f"{context}: duplicate duration bucket")
                previous = key
                require(0 <= service < len(services) and -1 <= bucket <= 111 and cases > 0,
                        f"{context}: invalid duration count")
                closed_services[service] -= cases
                if bucket != -1:
                    measured += cases
                if raw:
                    key = stamp, services[service][0], bucket
                    require(expected_times.pop(key, 0) == cases, f"{context}: duration differs from source")
            require(not any(closed_services.values()), f"{context}: durations do not reconcile to closures")
    require(not expected_times, f"{city}: missing source durations")
    if city in TIMED:
        require(measured > 0, f"{city}: no valid closure times")
        print(f"{city}: {measured:,} of {statuses[0]:,} closed cases timed")
    require(not expected, f"{city}: raw rows missing from public data")
    require(len(used) == len(services), f"{city}: unused services")
    require(sum(statuses) == data["count"] == total, f"{city}: totals disagree")
    require(mapped == data["mapped"] and mapped >= total * .7, f"{city}: invalid map coverage")
    if city == "elpaso":
        require(all(areas[i]>0 for i in range(1,9)) and areas[0]<.1*total, "District coverage changed")
        print("El Paso counts by district (0 unassigned)", sorted(areas.items()))
    print(f"{city:7} {total:>8,} requests | {mapped:>8,} mapped | {len(used):3} services | "
          f"{statuses[0]:,} closed, {statuses[1]:,} open, {statuses[2]:,} other")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw", action="store_true", help="Compare all bins with output/raw-*.json")
    parser.add_argument("--data", type=Path, default=ROOT / "city/public/data")
    args = parser.parse_args()
    check_method()
    files = {"manifest.json", *(f"{city}.bin" for city in BOUNDS)}
    require({f.name for f in args.data.iterdir()} == files, "Unexpected or missing public data files")
    meta = json.loads((args.data / "manifest.json").read_bytes())
    require(set(meta) == {"start", "end", "checked", "totals"} and set(meta["totals"]) == set(BOUNDS),
            "Unexpected manifest fields or cities")
    start, end = date.fromisoformat(meta["start"]), date.fromisoformat(meta["end"])
    checked = datetime.fromisoformat(meta["checked"])
    require(checked.tzinfo and checked.date() > end and (end - start).days == DAYS - 1,
            "Expected 180 complete days before refresh")
    for city, total in meta["totals"].items():
        verify_city(args.data, city, start, total, args.raw)
    print(f"Validated {sum(meta['totals'].values()):,} reports across {DAYS} days, {start} through {end}.")
    if args.raw:
        print("All service, day, grid and status counts matched the five local source extracts.")


if __name__ == "__main__":
    main()
