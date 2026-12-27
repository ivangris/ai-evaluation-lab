"""Build a common reporting window from five published 311 feeds."""
import argparse
import gzip
import json
import math
import re
from bisect import bisect_left
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo
from cities import elpaso, dc, other, houston

# A broad geographical quality gate, not a legal city boundary.
CITIES = {
    "dc": (dc, (38.78, 39.01, -77.13, -76.90)),
    "elpaso": (elpaso, (31.55, 32.08, -106.68, -106.10)),
    "austin": (other, (30.05, 30.60, -98.04, -97.41)),
    "sf": (other, (37.70, 37.85, -122.53, -122.33)),
    "houston": (houston, (29.45, 30.20, -95.85, -95.00)),
}
PERIOD = 180
ROOT = Path(__file__).resolve().parents[1]
DAY = timedelta(days=1)
DEST = ROOT / "city/public/data"
# Inclusive upper limits in hours. Duration counts are separated from the map
# to preserve aggregation even where a cell contains a single request.
TIMED = {"dc", "austin", "sf", "houston"}
LIMITS = (0.25, 0.5, *range(1, 49), *(24 * d for d in range(3, 61)), 90*24, 180*24, 365*24)


def duration_bucket(hours):
    if type(hours) not in (float, int) or not math.isfinite(hours) or hours < 0:
        return -1
    return bisect_left(LIMITS, hours)

# Non-exclusive real-world issues are assigned to one reporting group.
GROUPS = {
    "General & feedback": (
        r"^general(?: request| inquiry)?$|dc government information|information reports?"
        r"|^311 (?:cc|e-comm) - other$|311 complaints?|feedback|service request copy"
        r"|records? request|case updates|follow-up|community voices|how am i driving"
        r"|^arr - general$|^rpd general$"
    ),
    "Graffiti": r"graffiti",
    "Noise": r"noise|music complaint",
    "Lighting & signals": (
        r"street ?lights?|light (?:out|not working|nuisance)|traffic lights?|signals?"
        r"|illumination|lighting|school (?:zone )?(?:beacons?|flashers|flashing lights)"
    ),
    "Animals & pests": r"animals?|rodents?|mosquito(?:es)?|wildlife|rats?|pets?|dogs?|bees?",
    "Water & drainage": r"water|watershed|sewage|sewer|drain(?:age)?|flood(?:ing)?|runoff|wpd",
    "Parking & vehicles": (
        r"parking|vehicles?|abandoned autos?|auto repair|citations?|dmv|rpp|engine idling"
        r"|booting complaint|pay-by-phone|charging station|taxi (?:complaint|compliment)"
        r"|abandoned bicycle"
    ),
    "Waste & cleaning": (
        r"waste|cleaning|clean-up|sweeping|sanitation|debris|trash|dumping|litter"
        r"|recycling|supercan|containers?|garbage|compost(?:ing)?|brush|bulk collection"
        r"|leaf collection|shopping carts?|snow|^arr - (?:bulk|collection|special services)"
    ),
    "Trees & parks": (
        r"trees?|parks?|parkland|rpd|irrigation|pruning|playgrounds?|trail maintenance"
        r"|landscaping|mowing|weeding|weed removal|aquatic|pool maintenance"
    ),
    "Streets & sidewalks": (
        r"streets?|road(?:s|way)?|potholes?|sidewalks?|alleys?|pavement|traffic|right of way"
        r"|curb|crosswalks?|medians?|guardrail|bicycle|bus stop|^tpw"
    ),
    "Property & permits": (
        r"permits?|buildings?|construction|property|tenants?|residen(?:ce|tial)|code officer"
        r"|zoning|inspection|rentals?|garage sale|yard sale|storage|unapproved surface|home use"
        r"|home occupations|business licensing|historic district|billboard|prohibited sale"
        r"|illegal (?:poster|postings)|(?:unauthorized|prohibited|temporary) signs?"
    ),
}

def family(service):
    # Specific task beats location or department. Whole words keep park, parking,
    # sign and signal distinct. Preserve the unmodified city label for drilldown.
    text = " ".join(service.casefold().split())
    if text in {"container replacement", "new resident container", "container repair",
                "add a can", "add a can cancellation"}:
        return "Waste & cleaning"
    if text == "fire hydrant":
        return "Water & drainage"
    if text == "weeds/trash/stagnant water on property":
        return "Property & permits"
    if text in {"rat replacement containers", "pet waste complaint", "trash or pet waste",
                "dog/animal feces", "wpd - lady bird lake debris issues"}:
        return "Waste & cleaning"
    if text in {"dc dog park maintenance (dgs)", "dc spray parks (dgs)"}:
        return "Trees & parks"
    if text == "unapproved yard or parking surface":
        return "Property & permits"
    if text in {"tpw - mowing medians", "street median maintenance"}:
        return "Streets & sidewalks"
    return next((name for name, pat in GROUPS.items() if re.search(rf"\b(?:{pat})\b", text)),
                "Other services")

def aggregate(city, rows, start, period=PERIOD):
    if city == "elpaso":
        from districts import district_for
    south, north, west, east = CITIES[city][1]
    dy = 0.5 / 111.32
    dx = dy / math.cos(math.radians((south+north)/2))
    services = {}
    days = [defaultdict(lambda: [0, 0, 0]) for _ in range(period)]
    durations = [defaultdict(int) for _ in range(period)] if city in TIMED else None
    count, mapped = 0, 0
    for created, service, lat, lon, state, hours in rows:
        offset = (date.fromisoformat(created) - start).days
        if not 0 <= offset < period:
            raise ValueError("Source returned dates outside the reporting period")
        if not service or len(service) > 200 or re.search(r"[<>\x00-\x1f]", service):
            raise ValueError("Invalid service field")
        idx = services.setdefault(service, len(services))
        if durations is not None and state == "closed":
            durations[offset][idx, duration_bucket(hours)] += 1
        x, y = -1, -1
        if lat is not None and lon is not None and south <= lat < north and west <= lon < east:
            x, y = int((lon-west)/dx), int((lat-south)/dy)
            mapped += 1
        district = district_for(lat, lon) if city == "elpaso" and x >= 0 else 0
        days[offset][idx, x, y, district][("closed", "open", "other").index(state)] += 1
        count += 1
    if not all(days) or mapped < count * .7:
        raise ValueError(f"{city} incomplete dates or unusually low map coverage")
    # Publish only service/day/grid counts. Coordinates describe the center of a cell.
    output = dict(city=city, start=str(start), count=count, mapped=mapped,
                grid=[south+dy/2, west+dx/2, dy, dx],
                types=[[s, family(s)] for s in services],
                days=[[v for key in sorted(day) for v in (*key[:3], *day[key])] for day in days])
    if city == "elpaso":
        # A cell can straddle districts. Keep its separate counts, never publish request points.
        output["districts"] = [[key[3] for key in sorted(day)] for day in days]
    if durations is not None:
        output["durations"] = [[v for key in sorted(day) for v in (*key, day[key])] for day in durations]
    return output

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache-end", type=date.fromisoformat, help="Use prechecked local files in output/")
    parser.add_argument("--out", type=Path, default=DEST)
    args = parser.parse_args()
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    now = datetime.now(timezone.utc)
    yesterday = now.astimezone(ZoneInfo("America/Los_Angeles")).date()-DAY
    with ThreadPoolExecutor(max_workers=5) as pool:
        if args.cache_end:
            end = args.cache_end
        else:
            end = min(yesterday, *pool.map(lambda city: CITIES[city][0].latest(city), CITIES))
            if end < yesterday-5*DAY:
                raise ValueError("A city has fallen more than five days behind")
        start = end - (PERIOD-1)*DAY
        def build(city):
            if args.cache_end:
                rows = json.loads((ROOT / f"output/raw-{city}.json").read_text(encoding="utf-8"))
            else:
                rows = CITIES[city][0].rows(city, start, end)
            data = aggregate(city, rows, start)
            block = gzip.compress(json.dumps(data, separators=(",", ":")).encode(), compresslevel=6, mtime=0)
            print(city, start, end, data["count"], "rows,", data["mapped"], "mapped,", len(block), "bytes", flush=True)
            return city, block, data["count"]
        completed = list(pool.map(build, CITIES))
    stamp = now.isoformat(timespec="seconds")
    for city, block, _ in completed:
        (out / (city+".bin")).write_bytes(block)
    meta = dict(start=str(start), end=str(end), checked=stamp, totals={c:n for c,_,n in completed})
    (out / "manifest.json").write_text(json.dumps(meta, indent=2)+"\n", encoding="utf-8")

if __name__ == "__main__":
    main()
