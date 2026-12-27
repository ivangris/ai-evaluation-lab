"""Public Socrata 311 feeds. All date filters use the city's floating local time."""

import csv
import gzip
import io
import json
import time
from collections import Counter
from datetime import date, datetime, timedelta
from http.client import HTTPException
from typing import NamedTuple
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen


class Source(NamedTuple):
    url: str
    created: str
    service: str
    latitude: str
    longitude: str
    status: str
    closed: str


SOURCES = {
    "austin": Source(
        "https://data.austintexas.gov/resource/xwdj-i9he",
        "sr_created_date", "sr_type_desc", "sr_location_lat", "sr_location_long",
        "sr_status_desc", "sr_closed_date",
    ),
    "sf": Source(
        "https://data.sf.gov/resource/vw6y-z8j6",
        "requested_datetime", "service_name", "lat", "long",
        "status_description", "closed_date",
    ),
}
DAY = timedelta(days=1)
LIMIT = 50_000


def _query(source, fmt, **parameters):
    query = urlencode({"$" + k: v for k, v in parameters.items()})
    request = Request(
        f"{source.url}.{fmt}?{query}",
        headers={"Accept-Encoding": "gzip", "User-Agent": "Municipal311Dashboard/1.0"},
    )
    for attempt in range(4):
        try:
            with urlopen(request, timeout=90) as response:
                data = response.read()
                if response.headers.get("Content-Encoding") == "gzip":
                    data = gzip.decompress(data)
                return data.decode("utf-8-sig")
        except (OSError, HTTPException, EOFError) as exc:
            temporary = not isinstance(exc, HTTPError) or exc.code in (408, 429, 500, 502, 503, 504)
            if not temporary or attempt == 3:
                raise
            time.sleep(2 ** (attempt + 1))


def latest(city: str) -> date:
    source = SOURCES[city]
    result = _query(source, "json", select=source.created, order=f"{source.created} DESC", limit=1)
    return date.fromisoformat(json.loads(result)[0][source.created][:10])


def _normalize(row):
    created, service, lat, lon, status, closed = row
    opened = datetime.fromisoformat(created)
    status = status.strip().lower()
    hours = None
    if status in {"closed", "closed -incomplete", "duplicate (closed)"}:
        state = "closed"
        if closed:
            elapsed = (datetime.fromisoformat(closed) - opened).total_seconds()
            if elapsed >= 0:
                hours = round(elapsed / 3600, 4)
    elif status in {"new", "open", "duplicate (open)", "pending", "work in progress"}:
        state = "open"
    else:
        state = "other"
    return (
        opened.date().isoformat(), service.strip() or "Unspecified",
        float(lat) if lat else None, float(lon) if lon else None, state, hours,
    )


def _window(field, start, stop):
    return f"{field} >= '{start}T00:00:00' AND {field} < '{stop}T00:00:00'"


def _batch(source, start, stop):
    # Pull disjoint date ranges without offsets. Split full pages instead of
    # guessing how many records the endpoint silently omitted.
    columns = source[1:]
    raw = _query(
        source, "csv", select=",".join(columns),
        where=_window(source.created, start, stop), limit=LIMIT,
    )
    data = csv.reader(io.StringIO(raw, newline=""), strict=True)
    if tuple(next(data)) != columns:
        raise ValueError(f"Unexpected 311 CSV columns from {source.url}")
    batch = [_normalize(row) for row in data]
    if len(batch) < LIMIT:
        yield from batch
        return
    if stop - start <= DAY:
        raise ValueError(f"Daily limit reached for {source.url} on {start}")
    middle = start + timedelta(days=(stop - start).days // 2)
    yield from _batch(source, start, middle)
    yield from _batch(source, middle, stop)


def rows(city: str, start: date, end: date):
    """Yield inclusive days. Reject a truncated or inconsistent export on exhaustion."""
    if start > end:
        raise ValueError("Reversed request window")
    source = SOURCES[city]
    stop = end + DAY
    expected = json.loads(_query(
        source, "json", select=f"date_trunc_ymd({source.created}) as day,count(*) as total",
        where=_window(source.created, start, stop), group="day", limit=(stop - start).days,
    ))
    totals = {r["day"][:10]: int(r["total"]) for r in expected}
    if len(totals) != (stop - start).days:
        raise ValueError(f"{city}: at least one day has no published records")
    seen = Counter()
    cursor = start
    while cursor < stop:
        following = min(cursor + timedelta(days=14), stop)
        for item in _batch(source, cursor, following):
            seen[item[0]] += 1
            yield item
        cursor = following
    if seen != totals:
        raise ValueError(f"{city}: 311 export does not match independently queried daily counts")
