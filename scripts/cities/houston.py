"""Houston 311 annual extracts, published at my311.houstontx.gov/servicerequestdata.html.

The city refreshes the current year daily and the previous three weekly.
Use Created Date Local (Central time) and Incident Case Type, never Title
or other free text. Case numbers are transient deduplication keys only.
"""

from datetime import date, datetime, timedelta
from http.client import HTTPException
import gzip
import json
import math
from pathlib import Path
from tempfile import NamedTemporaryFile
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


SOURCE = ("https://hfdapp.houstontx.gov/311/"
          "311-CRIS-Public-Data-Extract-D365-YTD-compressed-{year}.txt?nocache=true")
CACHE = Path(__file__).resolve().parents[2] / "output"
FIELDS = (b"365 Case Number", b"Latitude", b"Longitude", b"Created Date Local",
          b"Incident Case Type", b"State Code Name", b"Closed Date")
STATES = {b"Active": "open", b"Resolved": "closed", b"Cancelled": "other"}
DAY = timedelta(days=1)


def _point(lat, lon):
    if not lat or not lon:
        return None, None
    y, x = float(lat), float(lon)
    return (y, x) if math.isfinite(y) and math.isfinite(x) else (None, None)


def _duration(created, closed):
    # Closed Date has no UTC suffix. Compare local clocks, as for Socrata.
    if not closed:
        return None
    try:
        start = datetime.fromisoformat(created.decode("ascii"))
        finish = datetime.fromisoformat(closed.decode("ascii"))
        elapsed = (finish-start).total_seconds()
    except (ValueError, TypeError):
        return None
    return elapsed/3600 if elapsed >= 0 else None


def _parse(stream, year, size):
    # Monthly sections repeat the header. Read bytes so unrelated free-text
    # fields and their encoding never have to be interpreted or retained.
    cases = {}
    header = None
    received = 0
    for line in stream:
        received += len(line)
        row = line.rstrip(b"\r\n").split(b"|")
        if row[0] == FIELDS[0]:
            if header and header != row:
                raise ValueError("Houston 311 columns changed mid-file")
            header = row
            indexes = [header.index(name) for name in FIELDS]
            continue
        if row == [b""] or (header is None and len(row) == 1):
            continue
        # Some annual extracts end with a DOS EOF byte after the final CRLF.
        # Accept only the isolated marker at the advertised end of the file.
        if header and received == size and line == b"\x1a":
            continue
        if not header or len(row) != len(header):
            raise ValueError("Houston 311 export is malformed")
        key, lat, lon, timestamp, label, state, closed = (row[i] for i in indexes)
        day = date.fromisoformat(timestamp[:10].decode("ascii"))
        if not key or day.year != year:
            raise ValueError("Houston 311 case missing key or outside export year")
        point = _point(lat, lon)
        service = label.decode("utf-8").strip() or "Unspecified"
        status = STATES.get(state, "other")
        hours = _duration(timestamp, closed) if status == "closed" else None
        if key in cases:
            # No guaranteed sort order or update time for same-ID records.
            # Avoid assigning an arbitrary location or closure when they disagree.
            prev_day, prev_service, prev_point, prev_status, prev_hours = cases[key]
            if (prev_day, prev_service) != (day, service):
                raise ValueError("Houston 311 case has conflicting creation dates or services")
            if point != prev_point:
                point = (None, None)
            if prev_status != status:
                status = "other"
            if prev_hours != hours or status != "closed":
                hours = None
        cases[key] = (day, service, point, status, hours)
    if received != size or not cases:
        raise ValueError("Incomplete Houston 311 export")
    days = {}
    for day, service, point, status, hours in cases.values():
        days.setdefault(day.isoformat(), []).append([service, *point, status, hours])
    return days


def _download(year):
    request = Request(SOURCE.format(year=year), headers={"User-Agent": "CityScope/1.0"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=90) as response:
                return _parse(response, year, int(response.headers["Content-Length"]))
        except (OSError, HTTPException) as error:
            if attempt == 2 or isinstance(error, HTTPError) and error.code == 404:
                raise
            time.sleep(2 ** (attempt + 1))


def _year(year):
    # Share a short-lived reduced copy across the current and history builds.
    # Only the coarse grid aggregates produced by refresh_cities go to Pages.
    target = CACHE / f"houston-year-v2-{year}.json.gz"
    if target.exists() and 0 <= time.time() - target.stat().st_mtime < 3600:
        with gzip.open(target, "rt", encoding="utf-8") as file:
            return json.load(file)
    days = _download(year)
    CACHE.mkdir(exist_ok=True)
    with NamedTemporaryFile(dir=CACHE, delete=False) as temp:
        temp.write(gzip.compress(json.dumps(days, separators=(",", ":")).encode(), compresslevel=1))
    Path(temp.name).replace(target)
    return days


def latest(city: str) -> date:
    today = datetime.now(ZoneInfo("America/Chicago")).date()
    try:
        days = _year(today.year)
    except HTTPError as error:
        if error.code != 404 or today.timetuple().tm_yday > 5:
            raise
        days = _year(today.year - 1)
    return date.fromisoformat(max(days))


def rows(city: str, start: date, end: date):
    """Yield one record per published case for the inclusive local date window."""
    if start > end:
        raise ValueError("Reversed Houston request window")
    cursor = start
    while cursor <= end:
        year = cursor.year
        days = _year(year)
        while cursor.year == year and cursor <= end:
            stamp = cursor.isoformat()
            if not days.get(stamp):
                raise ValueError(f"Houston 311 has no published records for {stamp}")
            for service, lat, lon, status, hours in days[stamp]:
                yield stamp, service, lat, lon, status, hours
            cursor += DAY
