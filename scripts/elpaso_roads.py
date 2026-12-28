"""Build CityScope's independent El Paso road graph manually.

Use --refresh to request one regional Overpass extract (requires requests).
Use --input PATH to rebuild from a saved response (.json or .json.gz).
The default offline check needs only Python's standard library.
The site and daily 311 refresh do not call the Overpass service.

Derived database © OpenStreetMap contributors, distributed under ODbL 1.0.
https://www.openstreetmap.org/copyright
https://opendatacommons.org/licenses/odbl/1-0/
Source via the North America Overpass instance at ovp.dresel.systems.
The graph uses Texas nodes only. Truncation at state lines and exclusion
of conditional and restricted ways are conservative planning assumptions.
Speed estimates are assumptions capped by numeric posted limits. They do
not model signals, congestion, turn restrictions or vehicle dimensions.
"""

import argparse
from collections import Counter, defaultdict
from datetime import date, datetime
import gzip
import json
from math import ceil, cos, hypot, isfinite, radians
from pathlib import Path
import re


TARGET = Path(__file__).resolve().parents[1] / "city/public/streets/elpaso-roads.bin"
ENDPOINT = "https://ovp.dresel.systems/api-na/interpreter"
# Filter both ways and nodes. Overpass returns entire way node lists, so
# missing references at the border must break paths rather than join them.
QUERY = """[out:json][timeout:160];
area["ISO3166-2"="US-TX"]["admin_level"="4"]->.tx;
way["highway"~"^((motorway|trunk|primary|secondary|tertiary)(_link)?|unclassified|residential|service|living_street|road)$"](31.55,-106.68,32.08,-106.10)(area.tx)->.roads;
.roads out body qt;
node(w.roads)(31.55,-106.68,32.08,-106.10)(area.tx);out body qt;"""
SOURCE = "© OpenStreetMap contributors · ODbL 1.0 · Overpass North America (ovp.dresel.systems)"
MPH = {
    "motorway": 55, "trunk": 45, "primary": 35, "secondary": 30,
    "tertiary": 25, "motorway_link": 25, "trunk_link": 25,
    "primary_link": 20, "secondary_link": 20, "tertiary_link": 20,
    "residential": 20, "unclassified": 20, "living_street": 10, "service": 10,
}
ACCESS = ("motorcar", "motor_vehicle", "vehicle", "access")
PUBLIC = {"yes", "designated", "permissive", "official"}


def allowed(tags, direction=""):
    # More specific access tags supersede general permissions.
    for mode in ACCESS:
        for key in ([mode + ":" + direction, mode] if direction else [mode]):
            if key + ":conditional" in tags:
                return False
            if key in tags:
                return tags[key] in PUBLIC
    return True


def permitted(tags):
    road = tags.get("highway")
    if (road not in MPH or tags.get("area") == "yes" or tags.get("toll") == "yes"
            or "construction" in tags or "oneway:conditional" in tags):
        return False
    # Omit driveways, parking aisles, private facility routes and other
    # unclassified service lanes. Public alleys can provide local access.
    return road != "service" or tags.get("service") == "alley"


def speed(tags, direction):
    mph = MPH[tags["highway"]]
    limit = tags.get("maxspeed:" + direction, tags.get("maxspeed", ""))
    match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*(mph|km/h)?", limit.lower().strip())
    mps = mph * 0.44704
    if match:
        signed = float(match[1]) * (0.44704 if match[2] == "mph" else 1 / 3.6)
        if signed > 0:
            mps = min(mps, signed)
    return mps


def directions(tags):
    one = tags.get("oneway:motorcar", tags.get("oneway:motor_vehicle", tags.get("oneway")))
    if one is None:
        one = "yes" if tags.get("junction") == "roundabout" or tags["highway"] == "motorway" else "no"
    both = one in ("no", "false", "0")
    forward = (both or one in ("yes", "true", "1")) and allowed(tags, "forward")
    backward = (both or one == "-1") and allowed(tags, "backward")
    return speed(tags, "forward") if forward else 0, speed(tags, "backward") if backward else 0


def distance(a, b):
    # Local equirectangular distances in meters for short street segments.
    return 111195 * hypot((b[0] - a[0]) * cos(radians((a[1] + b[1]) / 2)), b[1] - a[1])


def segments(ids, coords, uses):
    # Compact shape points only. Preserve every shared OSM junction and
    # every bend departing more than 6 m from the rendered chord. Keep
    # intermediate nodes along straight roads to support local snapping.
    dist = 0
    start = previous = None
    shape = []
    for node in [*ids, None]:
        if node not in coords:
            if start is not None and start != previous and dist > 0:
                yield start, previous, dist
            start = previous = None
            shape = []
            dist = 0
            continue
        if start is None:
            start = previous = node
            continue
        a, b = coords[start], coords[node]
        chord = distance(a, b)
        if shape and (chord == 0 or any(
            abs((b[0]-a[0])*(y-a[1]) - (b[1]-a[1])*(x-a[0])) * 111195**2
            * cos(radians(a[1])) > 6 * chord for x, y in shape
        )):
            if start != previous and dist > 0:
                yield start, previous, dist
            start, dist, shape = previous, 0, []
        dist += distance(coords[previous], b)
        previous = node
        if uses[node] > 1 or dist >= 125:
            if start != node and dist > 0:
                yield start, node, dist
            start, dist, shape = node, 0, []
        else:
            shape.append(b)


def largest_component(edges):
    # Iterative Kosaraju. A directed path must exist in both directions
    # between every pair of public stops offered for route planning.
    outgoing, incoming = defaultdict(list), defaultdict(list)
    for a, b in edges:
        outgoing[a].append(b)
        incoming[b].append(a)
    seen = set()
    order = []
    for root in set(incoming) | set(outgoing):
        if root in seen:
            continue
        stack = [(root, False)]
        while stack:
            current, done = stack.pop()
            if done:
                order.append(current)
            elif current not in seen:
                seen.add(current)
                stack.append((current, True))
                stack.extend((v, False) for v in outgoing[current] if v not in seen)
    seen.clear()
    largest = set()
    for root in reversed(order):
        if root in seen:
            continue
        group = set()
        pending = [root]
        while pending:
            current = pending.pop()
            if current not in seen:
                group.add(current)
                seen.add(current)
                pending.extend(incoming[current])
        if len(group) > len(largest):
            largest = group
    return largest


def build(raw):
    if raw.get("remark"):
        raise ValueError("Overpass did not finish the regional extract")
    stamp = raw["osm3s"]["timestamp_osm_base"]
    observed = datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%SZ").date()
    coords, ways, uses = {}, [], Counter()
    for item in raw["elements"]:
        tags = item.get("tags", {})
        if item["type"] == "node":
            # Never route through a gate, barrier, toll booth or border post.
            if tags.get("barrier", "no") == "no" and allowed(tags):
                # Measure the same six-decimal geometry that the client sees.
                coords[item["id"]] = (round(item["lon"], 6), round(item["lat"], 6))
        elif item["type"] == "way" and permitted(tags):
            forward, backward = directions(tags)
            if forward or backward:
                ways.append((item["nodes"], forward, backward))
                uses.update(item["nodes"])
    edges = {}

    def insert(a, b, meters, mps):
        if mps and meters >= .05:
            # Round upwards so the path length cannot undercut its geographic
            # lower bound, or the effective speed exceed the chosen cap.
            length = ceil(meters * 10) / 10
            value = (ceil(length * 10 / mps) / 10, length)
            if (a, b) not in edges or value < edges[a, b]:
                edges[a, b] = value

    for ids, forward, backward in ways:
        for a, b, meters in segments(ids, coords, uses):
            insert(a, b, meters, forward)
            insert(b, a, meters, backward)
    keep = largest_component(edges)
    keys = sorted(keep, key=lambda k: (coords[k], k))
    index = {k: i for i, k in enumerate(keys)}
    nodes = [round(v * 1e6) for k in keys for v in coords[k]]
    arcs = sorted((index[a], index[b], m, s) for (a, b), (s, m) in edges.items() if a in keep and b in keep)
    print(f"OSM {stamp} · {len(ways):,} ways · {len(arcs):,}/{len(edges):,} directed edges connected")
    return dict(source=SOURCE, date=observed.isoformat(), nodes=nodes, edges=[v for arc in arcs for v in arc])


def verify(data):
    date.fromisoformat(data["date"])
    nodes, edges = data["nodes"], data["edges"]
    n = len(nodes) // 2
    if data["source"] != SOURCE or n < 20000 or len(nodes) % 2 or len(edges) % 4:
        raise ValueError("Incomplete road graph")
    for i in range(0, len(nodes), 2):
        x, y = nodes[i:i+2]
        if not (type(x) is type(y) is int and -106680000 <= x <= -106100000 and 31550000 <= y <= 32080000):
            raise ValueError("Invalid El Paso road coordinates")
    arcs = set()
    for i in range(0, len(edges), 4):
        a, b, meters, seconds = edges[i:i+4]
        if not (type(a) is type(b) is int and 0 <= a < n and 0 <= b < n and a != b
                and isfinite(meters) and isfinite(seconds) and min(meters, seconds) > 0):
            raise ValueError("Invalid road leg")
        # Mirror the admissible lower bound used by city/network.ts.
        lower = hypot(.091 * (nodes[2*a] - nodes[2*b]), .108 * (nodes[2*a+1] - nodes[2*b+1]))
        if meters < lower or meters > 55 * .44704 * seconds + 1e-7:
            raise ValueError("Road distance or time inconsistent with network bounds")
        arcs.add((a,b))
    if 4*len(arcs) != len(edges) or len(largest_component(arcs)) != n:
        raise ValueError("Duplicated or disconnected roads")
    print(f"{data['date']} · {n:,} nodes · {len(arcs):,} directed edges · strongly connected")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    action = parser.add_mutually_exclusive_group()
    action.add_argument("--refresh", action="store_true")
    action.add_argument("--input", type=Path)
    args = parser.parse_args()
    if not args.refresh and not args.input:
        verify(json.loads(gzip.decompress(TARGET.read_bytes())))
        return
    if args.refresh:
        import requests
        response = requests.get(ENDPOINT, params={"data": QUERY}, timeout=210,
                                headers={"User-Agent": "CityScope/1.0 (+https://github.com/ivangris/ai-evaluation-lab)"})
        response.raise_for_status()
        raw = response.json()
    else:
        buf = args.input.read_bytes()
        raw = json.loads(gzip.decompress(buf) if buf[:2] == b"\x1f\x8b" else buf)
    data = build(raw)
    verify(data)
    packed = gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    TARGET.write_bytes(packed)
    print(f"{len(packed):,} bytes written")


if __name__ == "__main__":
    main()
