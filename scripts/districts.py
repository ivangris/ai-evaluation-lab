"""El Paso 311 representative districts, pinned for comparisons over time.

Use --refresh to replace the checked-in boundaries, then rebuild both the
recent and historical data. The lookup runs on source coordinates before
the public map aggregates requests to 500 m cells. It never snaps a point
to a nearby district. Missing, outside and ambiguous points get district 0.
"""

import argparse
from collections import defaultdict
from datetime import datetime, timezone
from functools import cache
import json
from math import floor, isfinite
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen


DEST = Path(__file__).resolve().parents[1] / "city/public/context/districts.json"
URL = "https://gis.elpasotexas.gov/accela/rest/services/311/RepresentativeDistricts/MapServer/0"
SOURCE = "City of El Paso GIS · 311 Representative Districts"
# Interior label anchors in Leaflet [latitude, longitude] order. The geometry
# itself follows GeoJSON [longitude, latitude]. Anchors are checked on import.
LABELS = {
    1: [31.903, -106.551],
    2: [31.832, -106.449],
    3: [31.792, -106.357],
    4: [31.951, -106.419],
    5: [31.789, -106.232],
    6: [31.745, -106.276],
    7: [31.711, -106.330],
    8: [31.805, -106.519],
}


def fetch():
    query = urlencode(dict(where="1=1", outFields="DISTRICT", outSR=4326,
                           geometryPrecision=8, f="geojson"))
    request = Request(URL + "/query?" + query, headers={"User-Agent": "CityScope/1.0 public GIS"})
    with urlopen(request, timeout=60) as response:
        data = json.load(response)
    if data.get("type") != "FeatureCollection" or data.get("exceededTransferLimit"):
        raise ValueError("Incomplete district response")
    features = []
    for item in data["features"]:
        number = int(item["properties"]["DISTRICT"])
        geo = item["geometry"]
        features.append(dict(type="Feature", properties=dict(district=number, label=LABELS[number]),
                             geometry=dict(type=geo["type"], coordinates=geo["coordinates"])))
    features.sort(key=lambda f: f["properties"]["district"])
    return dict(type="FeatureCollection", source=SOURCE, url=URL,
                checked=datetime.now(timezone.utc).date().isoformat(), features=features)


def index_boundaries(data):
    """Group edges by narrow latitude bands to avoid scanning the entire map per point."""
    features = data["features"]
    numbers = [f["properties"]["district"] for f in features]
    if data["type"] != "FeatureCollection" or numbers != list(LABELS):
        raise ValueError("Expected one polygon for each of El Paso's eight districts")
    bands = defaultdict(list)
    for feature, district in zip(features, numbers):
        geometry = feature["geometry"]
        rings = geometry["coordinates"]
        if geometry["type"] != "Polygon" or not rings:
            raise ValueError("Unexpected district geometry, review new boundaries")
        bit = 1 << (district - 1)
        for ring in rings:
            if len(ring) < 4 or ring[0] != ring[-1]:
                raise ValueError("Open or incomplete district ring")
            for (x0, y0), (x1, y1) in zip(ring, ring[1:]):
                if not (-106.68 <= x0 <= -106.10 and 31.55 <= y0 <= 32.08):
                    raise ValueError("Boundary outside expected El Paso extent")
                for band in range(floor(min(y0, y1)*1000), floor(max(y0, y1)*1000)+1):
                    bands[band].append((bit, x0, y0, x1, y1))
    for f in features:
        properties = f["properties"]
        if locate(bands, *properties["label"]) != properties["district"]:
            raise ValueError("District label outside its polygon")
    return dict(bands)


def locate(bands, lat, lon):
    # Even-odd ray crossings toggle one bit per district, including interior
    # rings. A shared edge or two set bits cannot reliably identify an area.
    mask = 0
    for bit, x0, y0, x1, y1 in bands.get(floor(lat*1000), ()):
        if y0 == y1:
            if lat == y0 and min(x0, x1) <= lon <= max(x0, x1):
                return 0
        elif min(y0, y1) <= lat <= max(y0, y1):
            crossing = x0 + (lat-y0)*(x1-x0)/(y1-y0)
            if abs(lon - crossing) < 1e-10:
                return 0
            if (y0 > lat) != (y1 > lat) and lon < crossing:
                mask ^= bit
    return mask.bit_length() if mask.bit_count() == 1 else 0


@cache
def boundaries():
    return index_boundaries(json.loads(DEST.read_bytes()))


def district_for(lat, lon):
    if lat is None or lon is None or not isfinite(lat) or not isfinite(lon):
        return 0
    return locate(boundaries(), lat, lon)


def check(data):
    if data["source"] != SOURCE or data["url"] != URL:
        raise ValueError("Unexpected district source")
    datetime.strptime(data["checked"], "%Y-%m-%d")
    index = index_boundaries(data)
    # Check a polygon with a hole, overlapping polygons and exact edges.
    def square(bit, a, b):
        points = [(a,a), (b,a), (b,b), (a,b), (a,a)]
        return [(bit, *p, *q) for p, q in zip(points, points[1:])]
    edges = square(1, 0, 4) + square(1, 1, 2) + square(2, 3, 5)
    for y, x, expected in [(0.5, 3, 1), (1.5, 1.5, 0), (3.5, 3.5, 0), (4.5, 4.5, 2),
                           (0, 1, 0), (1, 1, 0), (2.5, 4, 0), (6, 6, 0)]:
        if locate({floor(y*1000): edges}, y, x) != expected:
            raise ValueError("District geometry check failed")
    if locate(index, 31.65, -106.55) or any(district_for(*p) for p in [
        (None, -106.52), (31.8, None), (float("nan"), -106.52),
    ]):
        raise ValueError("Invalid location assigned a district")
    print(f"Verified all eight El Paso council districts, boundaries dated {data['checked']}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Verify the local geometry offline (default)")
    mode.add_argument("--refresh", action="store_true", help="Update the pinned EP311 district polygons")
    args = parser.parse_args()
    payload = fetch() if args.refresh else json.loads(DEST.read_bytes())
    check(payload)
    if args.refresh:
        DEST.parent.mkdir(parents=True, exist_ok=True)
        DEST.write_bytes((json.dumps(payload, separators=(",", ":"), ensure_ascii=False,
                                     allow_nan=False) + "\n").encode())
