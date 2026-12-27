"""Washington, DC • Office of Unified Communications, annual 311 layers (CC BY 4.0).

https://catalog.data.gov/dataset/311-city-service-requests-in-2026
"""

import gzip
import json
import re
import time
from datetime import date, datetime, timedelta
from functools import lru_cache
from http.client import IncompleteRead
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


BASE = "https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/ServiceRequests/FeatureServer"
EASTERN = ZoneInfo("America/New_York")
FIELDS = "ADDDATE,RESOLUTIONDATE,SERVICEORDERSTATUS,SERVICECODEDESCRIPTION,LATITUDE,LONGITUDE"
DAY = timedelta(days=1)


def _get(path="", **params):
    url = BASE + path + "?" + urlencode({"f": "json", **params})
    request = Request(url, headers={"Accept-Encoding": "gzip"})
    for attempt in range(4):
        try:
            with urlopen(request, timeout=90) as response:
                raw = response.read()
                if response.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
            value = json.loads(raw)
            if "error" in value:
                raise RuntimeError(f"DC 311 query failed: {value['error']}")
            return value
        except (OSError, EOFError, IncompleteRead, ValueError, RuntimeError):
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


@lru_cache(maxsize=1)
def _layers():
    # Annual layer numbers are not contiguous. Skip rolling and fiscal-year views.
    result = {}
    for item in _get()["layers"]:
        match = re.fullmatch(r"All Service Requests - ([0-9]{4})", item["name"])
        if match:
            year = int(match[1])
            if year in result:
                raise ValueError(f"Ambiguous DC annual layer for {year}")
            result[year] = f"/{int(item['id'])}/query"
    return result


def _day(milliseconds):
    # Date filters use the layer's local zone. Responses are UTC epoch milliseconds.
    return datetime.fromtimestamp(milliseconds / 1000, EASTERN).date()


def latest(city: str) -> date:
    if city != "dc":
        raise ValueError(city)
    today = datetime.now(EASTERN).date()
    for year in (today.year, today.year - 1):
        if year not in _layers():
            continue
        result = _get(
            _layers()[year],
            where=f"ADDDATE < TIMESTAMP '{today + DAY} 00:00:00'",
            returnGeometry="false",
            outFields="ADDDATE",
            orderByFields="ADDDATE DESC",
            resultRecordCount=1,
        )
        if result["features"]:
            return _day(result["features"][0]["attributes"]["ADDDATE"])
    raise RuntimeError("No recent DC 311 records")


def _where(start, until):
    return f"ADDDATE >= TIMESTAMP '{start} 00:00:00' AND ADDDATE < TIMESTAMP '{until} 00:00:00'"


def _records(path, start, until):
    result = _get(
        path,
        where=_where(start, until),
        outFields=FIELDS,
        returnGeometry="false",
        resultType="standard",
        resultRecordCount=32000,
        orderByFields="ADDDATE,OBJECTID",
    )
    if result.get("exceededTransferLimit"):
        # Disjoint time windows avoid shifting page offsets during updates.
        if until - start == DAY:
            raise RuntimeError(f"DC 311 truncated {start}")
        middle = start + timedelta(days=(until - start).days // 2)
        yield from _records(path, start, middle)
        yield from _records(path, middle, until)
        return
    for feature in result["features"]:
        row = feature["attributes"]
        created, closed = row["ADDDATE"], row["RESOLUTIONDATE"]
        day = _day(created)
        if not start <= day < until:
            raise ValueError(f"DC 311 date outside requested window: {day}")
        status = (row["SERVICEORDERSTATUS"] or "").strip().lower()
        state = "other"
        if status.startswith("closed"):
            state = "closed"
        elif status.startswith("open") or status in {"in-progress", "in progress"}:
            state = "open"
        hours = None
        if state == "closed" and closed is not None and closed >= created:
            hours = (closed - created) / 3_600_000
        category = (row["SERVICECODEDESCRIPTION"] or "").strip() or "Unspecified"
        yield day.isoformat(), category, row["LATITUDE"], row["LONGITUDE"], state, hours


def rows(city: str, start: date, end: date):
    """Yield service rows for the inclusive local date range, checking annual counts."""
    if city != "dc" or start > end:
        raise ValueError((city, start, end))
    for year in range(start.year, end.year + 1):
        path = _layers()[year]
        first = max(start, date(year, 1, 1))
        until = min(end + DAY, date(year + 1, 1, 1))
        cursor = first
        count = 0
        while cursor < until:
            stop = min(cursor + 14 * DAY, until)
            for record in _records(path, cursor, stop):
                count += 1
                yield record
            cursor = stop
        expected = _get(path, where=_where(first, until), returnCountOnly="true")["count"]
        if expected != count:
            raise ValueError(f"DC 311 expected {expected} records for {year}, received {count}")
