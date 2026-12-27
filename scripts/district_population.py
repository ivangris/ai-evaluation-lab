"""Reproduce El Paso's Census block estimates on the exact published council map.

Run manually after a boundary revision. No census lookup is needed at runtime.
The default compares a fresh computation to the checked-in denominators.
"""

import argparse
from collections import Counter
from hashlib import sha256
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from districts import DEST, district_for


SOURCE = "https://tigerweb.geo.census.gov/arcgis/rest/services/Census2020/Tracts_Blocks/MapServer/2"
OUTPUT = Path(__file__).resolve().parents[1] / "city" / "districtPopulation.json"
# El Paso County, Texas, FIPS 48141. Census 2020 State_County/MapServer/1.
COUNTY_POPULATION = 865657


def fetch():
    query = urlencode(dict(f="json", where="STATE='48' AND COUNTY='141' AND POP100>0",
                           outFields="GEOID,INTPTLAT,INTPTLON,POP100", returnGeometry="false"))
    req = Request(SOURCE + "/query?" + query, headers={"User-Agent": "CityScope/1.0 census verification"})
    with urlopen(req, timeout=120) as response:
        data = json.load(response)
    if "features" not in data or data.get("exceededTransferLimit"):
        raise ValueError("Incomplete Census block result")
    return [row["attributes"] for row in data["features"]]


def aggregate(rows):
    seen = set()
    counts = Counter()
    for row in rows:
        geoid = row["GEOID"]
        if not geoid.startswith("48141") or geoid in seen:
            raise ValueError("Unexpected geography or duplicate Census block")
        seen.add(geoid)
        pop = row["POP100"]
        if not (pop > 0 and int(pop) == pop):
            raise ValueError("Invalid population count")
        district = district_for(float(row["INTPTLAT"]), float(row["INTPTLON"]))
        counts[district] += int(pop)
    if sum(counts.values()) != COUNTY_POPULATION or set(counts) != set(range(9)):
        raise ValueError("County population or council district coverage changed")
    # District 0 contains primarily county residents outside the council map.
    # It must never be used as a denominator for unassigned requests.
    counts.pop(0)
    return {"source": SOURCE, "year": 2020, "countyBlocks": len(seen),
            "boundarySHA256": sha256(DEST.read_bytes()).hexdigest(),
            "population": dict(sorted(counts.items()))}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="Replace the checked-in Census estimates")
    args = parser.parse_args()
    result = aggregate(fetch())
    formatted = (json.dumps(result, indent=2) + "\n").encode()
    print("2020 residents by district", result["population"], "total", sum(result["population"].values()))
    if args.write:
        OUTPUT.write_bytes(formatted)
    elif OUTPUT.read_bytes() != formatted:
        raise ValueError("District baselines differ. Review the boundaries and Census source before --write.")
