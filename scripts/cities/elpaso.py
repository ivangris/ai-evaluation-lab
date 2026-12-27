"""City of El Paso GIS Division, EP311 public request points.

Only the service, creation day, point and current disposition are used. This
layer does not supply a completion timestamp. Never infer one from status.
"""

import gzip
import json
import re
import time
from datetime import date, datetime, timedelta
from http.client import HTTPException
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from zoneinfo import ZoneInfo


LAYER = "https://gis.elpasotexas.gov/accela/rest/services/311/Requests/FeatureServer/0"
_LOCAL = ZoneInfo("America/Denver")
# The layer includes non-service entries, particularly on 8 December 2026.
# Include only the recognizable municipal groups, not arbitrary form text.
_CATEGORIES = (
    "ADA Accessibility", "City Parks and Urban Trails", "Code Enforcement",
    "Environmental Services Requests", "Graffiti", "Illegal Dumping",
    "Other Requests", "Property, Zoning and Permit Concerns", "Sidewalk Issue",
    "Street and Alley Maintenance", "Traffic Light or Sign",
)
_SERVICES = "request_category IN (" + ",".join(f"'{c}'" for c in _CATEGORIES) + ")"
_STATES = {
    "Completed": "closed",
    "Submitted": "open",
    "Reassigned": "open",
    "In Progress": "open",
    "Duplicate": "other",
    "Cancelled": "other",
}


def _query(**params):
    url = LAYER + "/query?" + urlencode({"f": "json", **params})
    request = Request(url, headers={
        "User-Agent": "Municipal311/1.0 (+https://github.com/ivangris/ai-evaluation-lab)",
        "Accept": "application/json",
        "Accept-Encoding": "gzip",
    })
    for attempt in range(3):
        try:
            with urlopen(request, timeout=65) as response:
                body = response.read()
                if response.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
            data = json.loads(body)
            if "error" in data:
                raise RuntimeError(f"EP311 query error: {data['error'].get('message')}")
            return data
        except (OSError, HTTPException, EOFError, json.JSONDecodeError) as exc:
            temporary = not isinstance(exc, HTTPError) or exc.code in (408, 429, 500, 502, 503, 504)
            if not temporary or attempt == 2:
                raise
            time.sleep(2 ** attempt)


def _day(created_at):
    return datetime.fromtimestamp(created_at / 1000, _LOCAL).date()


def latest(city: str) -> date:
    if city != "elpaso":
        raise ValueError(city)
    # Ordinary features carry a UTC epoch. The server's aggregate MAX date
    # instead returns local wall time encoded as UTC and can shift the day.
    tomorrow = datetime.now(_LOCAL).date() + timedelta(days=1)
    where = f"{_SERVICES} AND created_at < TIMESTAMP '{tomorrow} 00:00:00'"
    result = _query(where=where, outFields="created_at", returnGeometry="false",
                    orderByFields="created_at DESC", resultRecordCount=1)
    if not result["features"]:
        raise RuntimeError("No EP311 service dates available")
    return _day(result["features"][0]["attributes"]["created_at"])


def rows(city: str, start: date, end: date):
    """Read the inclusive window in Mountain local days, including DST."""
    if city != "elpaso":
        raise ValueError(city)
    if start > end:
        raise ValueError("EP311 start must precede or equal end")
    # ArcGIS interprets TIMESTAMP literals in the layer's declared time zone.
    stop = end + timedelta(days=1)
    where = (f"{_SERVICES} AND created_at >= TIMESTAMP '{start} 00:00:00' "
             f"AND created_at < TIMESTAMP '{stop} 00:00:00'")
    result = _query(where=where, outFields="created_at,request_category,request_type,status",
                    returnGeometry="true", outSR=4326, geometryPrecision=4)
    if result.get("exceededTransferLimit"):
        if start == end:
            raise RuntimeError("EP311 truncated a single day")
        middle = start + (end - start) // 2
        yield from rows(city, start, middle)
        yield from rows(city, middle + timedelta(days=1), end)
        return
    for feature in result["features"]:
        a = feature["attributes"]
        day = _day(a["created_at"])
        if not start <= day <= end or a["request_category"] not in _CATEGORIES:
            raise ValueError("EP311 record outside requested scope")
        point = feature.get("geometry") or {}
        service = (a["request_type"] or "").strip()
        if not re.fullmatch(r"[A-Za-z][ A-Za-z0-9/.,&()'’-]{0,94}", service):
            service = a["request_category"]
        state = _STATES.get(a["status"], "other")
        yield day.isoformat(), service, point.get("y"), point.get("x"), state, None
