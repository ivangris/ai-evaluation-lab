"""Optional daily NWS outlook. https://www.weather.gov/documentation/services-web-api

Use the CityScope map centers to look up a forecast grid at each refresh.
Peak precipitation chance is the largest value shown in the hourly feed.
It is not a probability of crossing a rainfall threshold. Peak wind excludes
gusts. Grid accumulations separately bound the forecast local-day amount.
"""

import argparse
import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, time as clock, timedelta, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


OUT = Path(__file__).resolve().parents[1] / "city/public/context/forecast.json"
LOCATIONS = {
    "elpaso": (31.818, -106.394, "America/Denver"),
    "austin": (30.306, -97.742, "America/Chicago"),
    "dc": (38.9, -77.01, "America/New_York"),
    "houston": (29.795, -95.385, "America/Chicago"),
    "sf": (37.756, -122.438, "America/Los_Angeles"),
}
UTC = timezone.utc
HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
MAX_AGE = 36 * HOUR
FAILURES = (OSError, HTTPException, KeyError, ValueError, TypeError, IndexError, AttributeError, OverflowError)


def source(city):
    lat, lon, _ = LOCATIONS[city]
    return f"https://forecast.weather.gov/MapClick.php?lat={lat}&lon={lon}"


def stamp(value):
    instant = datetime.fromisoformat(value)
    if instant.tzinfo is None:
        raise ValueError("Missing forecast offset")
    return instant.astimezone(UTC)


def number(value, maximum):
    return type(value) in (int, float) and math.isfinite(value) and 0 <= value <= maximum


def accumulation(grid, issued):
    """Read QPF in millimeters, accepting only the same forecast issuance."""
    field = grid["quantitativePrecipitation"]
    if stamp(grid["updateTime"]) != issued or field["uom"] != "wmoUnit:mm":
        return []
    windows = []
    for point in field["values"]:
        when, duration = point["validTime"].split("/")
        match = re.fullmatch(r"PT([1-6])H", duration)
        if match and number(point["value"], 1000):
            start = stamp(when)
            windows.append((start, start + int(match[1]) * HOUR, point["value"]))
    return sorted(windows)


def amount(windows, start, end):
    # NWS windows can straddle local midnight. Do not invent an hourly rate.
    # Include only complete windows for the lower bound and all overlaps for
    # the upper bound. This interval reflects time allocation, not uncertainty
    # in the weather forecast. Exclude incomplete or overlapping series.
    cursor = start
    low = high = 0
    for left, right, mm in windows:
        if left >= end or right <= start:
            continue
        if max(start, left) != cursor:
            return None
        cursor = min(right, end)
        high += mm
        if start <= left and right <= end:
            low += mm
    if cursor != end:
        return None
    return {"low": round(low / 25.4, 5), "high": round(high / 25.4, 5)}


def peak(values):
    return None if None in values else max(values)


def summarize(city, periods, windows, now):
    hours = {}
    for period in periods:
        when = stamp(period["startTime"])
        if when in hours or stamp(period["endTime"]) != when + HOUR:
            raise ValueError("Duplicate or non-hourly period")
        precip = period.get("probabilityOfPrecipitation") or {}
        chance = precip.get("value") if precip.get("unitCode") == "wmoUnit:percent" else None
        speed = re.fullmatch(r"(?:\d+ to )?(\d+) mph", period.get("windSpeed") or "")
        wind = int(speed[1]) if speed else None
        hours[when] = (chance if number(chance, 100) else None, wind if number(wind, 300) else None)

    zone = ZoneInfo(LOCATIONS[city][2])
    today = now.astimezone(zone).date()
    days = []
    for offset in range(1, 8):
        day = today + offset * DAY
        left = datetime.combine(day, clock(), zone).astimezone(UTC)
        right = datetime.combine(day + DAY, clock(), zone).astimezone(UTC)
        # Iterate UTC hours so both occurrences of 1 AM on a fall-back day
        # are counted and a spring-forward day needs only 23 readings.
        rows = [hours.get(left + i * HOUR) for i in range((right - left) // HOUR)]
        if None in rows:
            continue
        chances, winds = zip(*rows)
        days.append(dict(date=day.isoformat(), precipChance=peak(chances),
                         windMph=peak(winds), precipIn=amount(windows, left, right)))
    return days


def validate(city, entry):
    if set(entry) != {"url", "issued", "checked", "cached", "days"} or entry["url"] != source(city):
        raise ValueError("Unexpected forecast source")
    checked = stamp(entry["checked"])
    if not 0 <= (checked - stamp(entry["issued"])) / HOUR <= MAX_AGE / HOUR:
        raise ValueError("Forecast was stale at retrieval")
    days = entry["days"]
    if type(entry["cached"]) is not bool or type(days) is not list or not 1 <= len(days) <= 7:
        raise ValueError("Missing forecast periods")
    today = checked.astimezone(ZoneInfo(LOCATIONS[city][2])).date()
    previous = today
    for row in days:
        day = date.fromisoformat(row["date"])
        if set(row) != {"date", "precipChance", "windMph", "precipIn"} or not previous < day <= today + 7 * DAY:
            raise ValueError("Invalid forecast dates or columns")
        previous = day
        for key, maximum in [("precipChance", 100), ("windMph", 300)]:
            if row[key] is not None and not number(row[key], maximum):
                raise ValueError("Invalid forecast peak")
        bounds = row["precipIn"]
        if bounds is not None and (set(bounds) != {"low", "high"}
                                   or not number(bounds["high"], 1000)
                                   or not number(bounds["low"], bounds["high"])):
            raise ValueError("Invalid forecast precipitation bounds")


def fetch(url):
    request = Request(url, headers={
        "User-Agent": "CityScope/1.0 (+https://github.com/ivangris/ai-evaluation-lab)",
        "Accept": "application/geo+json",
    })
    for attempt in range(2):
        try:
            with urlopen(request, timeout=12) as response:
                return json.load(response)["properties"]
        except (OSError, HTTPException, ValueError):
            if attempt:
                raise
            time.sleep(5)


def update(city, previous, get=fetch, now=None):
    lat, lon, zone = LOCATIONS[city]
    try:
        point = get(f"https://api.weather.gov/points/{lat},{lon}")
        grid = point["forecastGridData"]
        if not re.fullmatch(r"https://api\.weather\.gov/gridpoints/[A-Z]{3}/[0-9]+,[0-9]+", grid):
            raise ValueError("Unexpected forecast grid")
        hourly = get(grid + "/forecast/hourly")
        issued = stamp(hourly["updateTime"])
        try:
            windows = accumulation(get(grid), issued)
        except FAILURES:
            windows = []
        checked = now or datetime.now(UTC)
        entry = dict(url=source(city), issued=issued.isoformat(), checked=checked.isoformat(timespec="seconds"),
                     cached=False, days=summarize(city, hourly["periods"], windows, checked))
        validate(city, entry)
        return entry
    except FAILURES as exc:
        print(f"{city} NWS update unavailable ({type(exc).__name__})")
    try:
        checked = now or datetime.now(UTC)
        validate(city, previous)
        if stamp(previous["checked"]) <= checked <= stamp(previous["issued"]) + MAX_AGE:
            today = checked.astimezone(ZoneInfo(zone)).date().isoformat()
            days = [row for row in previous["days"] if row["date"] > today]
            if days:
                return dict(previous, cached=True, days=days)
    except FAILURES:
        pass
    return None


def check_fixtures():
    from contextlib import redirect_stdout
    from io import StringIO

    def require(condition):
        if not condition:
            raise ValueError("NWS forecast fixture failed")

    # The two local dates have 23 and 25 distinct observations respectively.
    for instant, n in [("2026-03-08T07:00:00Z", 23), ("2026-11-01T06:00:00Z", 25)]:
        start = stamp(instant)
        now = start - 2 * HOUR
        periods = [
            {"startTime": (start + i * HOUR).isoformat(),
             "endTime": (start + (i + 1) * HOUR).isoformat(),
             "windSpeed": f"{i} mph",
             "probabilityOfPrecipitation": {"value": 100 - i, "unitCode": "wmoUnit:percent"}}
            for i in range(n)
        ]
        days = summarize("elpaso", periods, [], now)
        require(days == [{"date": instant[:10], "windMph": n - 1, "precipChance": 100, "precipIn": None}])
        require(not summarize("elpaso", periods[1:], [], now))
        periods[1]["probabilityOfPrecipitation"]["value"] = None
        require(summarize("elpaso", periods, [], now)[0]["precipChance"] is None)

    # Five 0.10-inch windows including two that cross the day's boundaries.
    start = stamp("2026-02-01T07:00:00Z")
    windows = [(start + i * HOUR, start + (i + 6) * HOUR, 2.54) for i in range(-1, 24, 6)]
    require(amount(windows, start, start + DAY) == {"low": 0.3, "high": 0.5})
    require(amount(windows[1:], start, start + DAY) is None)
    require(amount([windows[0]] + windows, start, start + DAY) is None)

    def offline(url):
        raise OSError("Offline fixture")

    entry = dict(url=source("elpaso"), issued=now.isoformat(), checked=now.isoformat(),
                 cached=False, days=days)
    with redirect_stdout(StringIO()):
        require(update("elpaso", entry, offline, now + HOUR) == dict(entry, cached=True))
        require(update("elpaso", entry, offline, now + MAX_AGE + HOUR) is None)
        require(update("houston", entry, offline, now) is None)
    print("NWS forecast checks passed for DST, missing values, midnight, gaps and cached data.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Validate an offline snapshot")
    args = parser.parse_args()
    data = json.loads(OUT.read_bytes()) if OUT.exists() else {"cities": {}}
    if args.check:
        check_fixtures()
        if not OUT.exists() or set(data) != {"cities"} or type(data["cities"]) is not dict:
            raise ValueError("Missing forecast snapshot")
        if not data["cities"].keys() <= LOCATIONS.keys():
            raise ValueError("Unknown forecast city")
        for city, entry in data["cities"].items():
            validate(city, entry)
    else:
        with ThreadPoolExecutor(max_workers=3) as pool:
            records = pool.map(lambda c: update(c, data["cities"].get(c, {})), LOCATIONS)
            data = {"cities": {city: r for city, r in zip(LOCATIONS, records) if r}}
        OUT.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for city in LOCATIONS:
        entry = data["cities"].get(city, {})
        print(f"{city} NWS outlook: {len(entry.get('days', []))} days, {entry.get('issued', 'unavailable')}")


if __name__ == "__main__":
    main()
