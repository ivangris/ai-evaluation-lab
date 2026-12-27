"""Publish daily station precipitation alongside the common 311 date window.

Regional Climate Centers ACIS StnData, https://docs.rcc-acis.org/acisws/.
The station's published climate date is used as-is. A gauge represents one
location, and the station's observation day can differ from a civil day.
"""

import json
import math
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from http.client import HTTPException
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


PUBLIC = Path(__file__).resolve().parents[1] / "city/public"
MANIFEST = PUBLIC / "data/manifest.json"
OUT = PUBLIC / "context/weather.json"
STATIONS = {
    "elpaso": ("USW00023044", "El Paso International Airport"),
    "dc": ("USW00013743", "Washington Reagan National Airport"),
    "austin": ("USW00013958", "Austin Camp Mabry"),
    "sf": ("USW00023272", "San Francisco Downtown"),
    "houston": ("USW00012918", "Houston William P. Hobby Airport"),
}
SOURCE = "Regional Climate Centers · ACIS"
API = "https://data.rcc-acis.org/StnData"
# El Paso International Airport (USW00023044). NOAA 1991–2020 monthly
# precipitation normals in inches, January to December. Static by definition.
NORMALS = [0.39, 0.40, 0.24, 0.17, 0.43, 0.73, 1.58, 1.67, 1.52, 0.59, 0.43, 0.63]
NORMALS_URL = (
    "https://www.ncei.noaa.gov/access/services/data/v1?"
    "dataTypes=MLY-TMAX-NORMAL%2CMLY-TMIN-NORMAL%2CMLY-TAVG-NORMAL%2CMLY-PRCP-NORMAL%2CMLY-SNOW-NORMAL"
    "&dataset=normals-monthly-1991-2020&format=pdf&stations=USW00023044#page=2"
)


def dates(start, end):
    a, b = date.fromisoformat(start), date.fromisoformat(end)
    if a > b:
        raise ValueError("Reversed date range")
    return [(a + timedelta(days=i)).isoformat() for i in range((b-a).days + 1)]


def station_url(station, start, end):
    return API + "?" + urlencode(dict(sid=station, sdate=start, edate=end,
                                       elems="pcpn", meta="name,sids"), safe=",")


def amount(value):
    # The A flag marks a multi-day accumulation, not a daily total.
    if value is None or value == "M" or (
        isinstance(value, str) and re.fullmatch(r"(?:\d+(?:\.\d+)?|T|M)A", value)
    ):
        return None
    if value == "T":
        return value
    if isinstance(value, str) and re.fullmatch(r"\d+(?:\.\d+)?", value):
        value = float(value)
    if type(value) not in (float, int) or not math.isfinite(value) or value < 0:
        raise ValueError("Invalid daily precipitation")
    return value


def parse(result, station, days):
    if "error" in result or station not in {s.split()[0] for s in result["meta"]["sids"]}:
        raise ValueError("Missing or mismatched ACIS station")
    rows = result["data"]
    if len(rows) != len(days):
        raise ValueError("Incomplete ACIS date range")
    observations = {}
    for expected, (day, value) in zip(days, rows):
        if day != expected:
            raise ValueError("Unexpected ACIS date or duplicate")
        observations[day] = amount(value)
    if all(value is None for value in observations.values()):
        raise ValueError("No daily observations")
    return observations


def fetch(url):
    request = Request(url, headers={"User-Agent": "CityScope/1.0 (+https://github.com/ivangris/ai-evaluation-lab)"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=25) as stream:
                return json.load(stream)
        except (OSError, HTTPException, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** attempt)


def update(city, manifest, previous, get=fetch):
    station, name = STATIONS[city]
    start = "2025-03-01" if city == "elpaso" else min("2026-01-01",manifest["start"])
    days = dates(start, manifest["end"])
    url = station_url(station, start, manifest["end"])
    try:
        values = parse(get(url), station, days)
        checked = datetime.now(timezone.utc).isoformat(timespec="seconds")
        cached = False
    except (OSError, HTTPException, ValueError, TypeError, KeyError, IndexError, AttributeError) as exc:
        # An outage must not block a new 311 release. Retain observations only
        # for the same gauge and exact dates. Never move dry days forward.
        old = previous if previous.get("station") == station else {}
        values = {day: amount(old.get("observations", {}).get(day)) for day in days}
        checked = old.get("checked", "")
        cached = True
        print(f"{city}: station update unavailable ({type(exc).__name__}), retaining overlapping dates")
    record = dict(station=station, name=name, source=SOURCE, url=url, checked=checked,
                  cached=cached, observations=values)
    if city == "elpaso":
        record.update(normals=NORMALS, normalsUrl=NORMALS_URL)
    return record


def main():
    manifest = json.loads(MANIFEST.read_bytes())
    previous = json.loads(OUT.read_bytes())["cities"] if OUT.exists() else {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        data = dict(zip(STATIONS, pool.map(
            lambda c: update(c, manifest, previous.get(c, {})), STATIONS
        )))
    for city, record in data.items():
        vals = list(record["observations"].values())
        print(f"{city} {record['station']}: {len(vals)} days, {vals.count(None)} missing, {vals.count('T')} traces")
    payload = dict(start=manifest["start"], end=manifest["end"], cities=data)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_bytes((json.dumps(payload, ensure_ascii=False, indent=2, allow_nan=False)+"\n").encode("utf-8"))


if __name__ == "__main__":
    main()
