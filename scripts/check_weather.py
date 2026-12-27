"""Check CityScope precipitation offline. --live compares a second ACIS CSV pull."""

import argparse
import csv
import io
import json
import math
from contextlib import redirect_stdout
from datetime import datetime
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from weather import MANIFEST, NORMALS_URL, OUT, SOURCE, STATIONS, amount, dates, parse, station_url, update


def check(condition, message):
    if not condition:
        raise ValueError(message)


def fixtures():
    fields = ["2024-02-28", "2024-02-29", "2024-03-01"]
    code = "USW00023044"
    sample = dict(meta={"sids": [code + " 6"]},
                  data=[[fields[0], "0.00"], [fields[1], "T"], [fields[2], "0.17"]])
    manifest = {"start": fields[0], "end": fields[-1]}
    check(dates(*manifest.values()) == fields, "Local leap day missing")
    check(list(parse(sample, code, fields).values()) == [0, "T", .17], "Precipitation decoding changed")
    check(all(amount(x) is None for x in ("2.40A", "M", None)), "Missing or accumulated data treated as daily")
    bad_requests = [
        lambda: parse(sample, "USW00013958", fields),
        lambda: parse(sample, code, fields[:-1]),
        lambda: parse(sample, code, [fields[0]] * 3),
        lambda: parse({"error": "no station"}, code, fields),
    ]
    for invalid in (-1, False, math.inf, math.nan, "invalid", "10 mm"):
        bad_requests.append(lambda x=invalid: amount(x))
    for case in bad_requests:
        try:
            case()
        except ValueError:
            continue
        raise ValueError("Invalid observation or station response accepted")

    # Check failure handling without making a network request.
    district = dict(sample, meta={"sids": ["USW00013743 6"]})
    fresh = update("dc", manifest, {}, lambda _: district)
    check(not fresh["cached"] and fresh["checked"], "Fresh station metadata missing")
    shifted = {"start": "2024-02-29", "end": "2024-03-02"}
    with redirect_stdout(io.StringIO()):
        cached = update("dc", shifted, fresh, lambda _: {"error": "unavailable"})
        wrong = update("sf", shifted, fresh, lambda _: {"error": "unavailable"})
    check(cached["cached"] and cached["checked"] == fresh["checked"], "Stale data labeled fresh")
    check(list(cached["observations"].values()) == ["T", .17, None], "Fallback moved or filled days")
    check(list(wrong["observations"].values()) == [None] * 3, "Fallback crossed cities")
    print("Weather fixtures passed for traces, accumulations, gaps, bad data and fallback dates.")


def compare_csv(station, dates_in_file, observations):
    # A separate CSV response uses element code 4, without the JSON parser or
    # input conversions from weather.py. Traces should match even on dry months.
    query = urlencode(dict(sid=station, sdate=dates_in_file[0], edate=dates_in_file[-1],
                           elems="4", output="csv"))
    req = Request("https://data.rcc-acis.org/StnData?" + query,
                  headers={"User-Agent": "CityScope/1.0 (+https://github.com/ivangris/ai-evaluation-lab)"})
    with urlopen(req, timeout=30) as response:
        rows = csv.reader(io.StringIO(response.read().decode("utf-8")))
    next(rows)  # Station name.
    for day, (key, raw) in zip(dates_in_file, rows, strict=True):
        check(day == key, f"{station}: CSV date mismatch at {day}")
        expected = None if raw == "M" or raw.endswith("A") else "T" if raw == "T" else float(raw)
        check(observations[day] == expected, f"{station}: CSV differs at {day}. Check for revisions.")


def verify_normals(record, live):
    # Independent monthly totals in hundredths of an inch, from NOAA's station PDF.
    hundredths = [39, 40, 24, 17, 43, 73, 158, 167, 152, 59, 43, 63]
    check(record["station"] == "USW00023044" and record["normalsUrl"] == NORMALS_URL,
          "Seasonal comparison station or source changed")
    check(record["normals"] == [x/100 for x in hundredths], "Monthly normals differ from the station PDF")
    if live:
        url = ("https://www.ncei.noaa.gov/access/services/data/v1?dataset=normals-monthly-1991-2020"
               "&stations=USW00023044&dataTypes=MLY-PRCP-NORMAL&format=csv&units=standard")
        with urlopen(url, timeout=30) as response:
            rows = list(csv.DictReader(io.StringIO(response.read().decode("utf-8"))))
        check(len(rows) == 12, "Expected 12 NOAA precipitation normals")
        for month, row in enumerate(rows, 1):
            check(row["STATION"] == record["station"] and int(row["DATE"]) == month
                  and float(row["MLY-PRCP-NORMAL"]) == record["normals"][month - 1],
                  f"NOAA monthly normal mismatch, month {month}")
    print("El Paso: 12 monthly precipitation normals verified" + (" against NOAA CSV" if live else ""))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Compare the ACIS daily CSV against all values")
    args = parser.parse_args()
    fixtures()
    data = json.loads(OUT.read_bytes())
    manifest = json.loads(MANIFEST.read_bytes())
    check(all(data[k] == manifest[k] for k in ("start", "end")), "Weather and city periods differ")
    check(set(data["cities"]) == set(STATIONS), "Expected the five configured weather stations")
    verify_normals(data["cities"]["elpaso"], args.live)
    for city, (code, name) in STATIONS.items():
        contents = data["cities"][city]
        check(contents["name"] == name and contents["station"] == code, f"{city} wrong station")
        start = "2025-03-01" if city == "elpaso" else min("2026-01-01",manifest["start"])
        window = dates(start, manifest["end"])
        check(contents["url"] == station_url(code, window[0], window[-1])
              and contents["source"] == SOURCE, f"{city} unexpected source")
        values = contents["observations"]
        check(list(values) == window, f"{city} missing or unexpected dates")
        missing = 0
        for day, v in values.items():
            if v is None:
                missing += 1
            else:
                check(v == "T" or (type(v) in (float, int) and math.isfinite(v) and v >= 0),
                      f"{city} {day} invalid observation")
        check(type(contents["cached"]) is bool, f"{city} missing refresh status")
        if contents["checked"]:
            check(datetime.fromisoformat(contents["checked"]).tzinfo, f"{city} missing time zone")
        else:
            check(contents["cached"] and missing == len(window), f"{city} unknown retrieval date")
        if args.live:
            compare_csv(code, window, values)
        print(f"{city} {code}: {len(window) - missing}/{len(window)} station days"
              + (", checked against ACIS CSV" if args.live else ""))


if __name__ == "__main__":
    main()
