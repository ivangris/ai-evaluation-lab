"""Weekly EIA retail fuel benchmarks, USD per U.S. gallon, including taxes.

The source workbooks linked under Standard Errors also contain the published
point estimates. Use regular gasoline across all formulations and on-highway
diesel. Geographic coverage differs by product. PADD definitions:
https://www.eia.gov/tools/glossary/?id=petrol
"""

import argparse
import json
import math
import time
from datetime import date, datetime, timedelta, timezone
from http.client import HTTPException
from io import BytesIO
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile

OUT = Path(__file__).resolve().parents[1] / "city/public/context/fuel.json"
SOURCE = "U.S. Energy Information Administration"
URL = "https://www.eia.gov/petroleum/gasdiesel/"
BOOKS = {
    "gasoline": ("mogas_recent_prices_and_SEs.xlsx", "Average_Price_All_Formulations"),
    "diesel": ("dieselfuel_recent_prices_and_SEs.xlsx", "Average_Price_On_Highway_Diesel"),
}
GULF = "Gulf Coast (PADD 3)"
ATLANTIC = "Central Atlantic (PADD 1B)"
AREAS = {
    "elpaso": {"gasoline": "Texas", "diesel": GULF},
    "austin": {"gasoline": "Texas", "diesel": GULF},
    "houston": {"gasoline": "Houston", "diesel": GULF},
    "sf": {"gasoline": "San Francisco", "diesel": "California"},
    "dc": {"gasoline": ATLANTIC, "diesel": ATLANTIC},
}
MAX_DAYS = 14
FAILURES = (OSError, HTTPException, BadZipFile, ElementTree.ParseError, RuntimeError,
            KeyError, IndexError, ValueError, OverflowError, TypeError, AttributeError)


def fetch(url):
    req = Request(url, headers={"User-Agent": "CityScope/1.0 (+https://github.com/ivangris/ai-evaluation-lab)"})
    for attempt in range(2):
        try:
            with urlopen(req, timeout=15) as r:
                if r.geturl().split("/")[2] != "www.eia.gov":
                    raise ValueError("Unexpected workbook host")
                data = r.read(2_000_001)
                if len(data) > 2_000_000:
                    raise ValueError("Unexpected workbook size")
                return data
        except (OSError, HTTPException):
            if attempt:
                raise
            time.sleep(2)


def sheet(content):
    """Read named data columns only, keeping empty spreadsheet cells aligned."""
    with ZipFile(BytesIO(content)) as book:
        def xml(path):
            if book.getinfo(path).file_size > 12_000_000:
                raise ValueError("Unexpected worksheet size")
            return ElementTree.fromstring(book.read(path))

        props = xml("xl/workbook.xml").find("{*}workbookPr")
        if props is not None and props.get("date1904") in {"1", "true"}:
            raise ValueError("Unexpected Excel date system")
        strings = (["".join(item.itertext()) for item in xml("xl/sharedStrings.xml")]
                   if "xl/sharedStrings.xml" in book.namelist() else [])
        headers = {}
        for row in xml("xl/worksheets/sheet1.xml").findall(".//{*}row"):
            fields = {}
            for cell in row.findall("{*}c"):
                col = cell.attrib["r"].rstrip("0123456789")
                value = cell.findtext("{*}v")
                if cell.get("t") == "s":
                    value = strings[int(value)]
                elif cell.get("t") == "inlineStr":
                    value = "".join(cell.find("{*}is").itertext())
                if value is not None:
                    fields[col] = value.strip()
            if not headers:
                headers = fields
            elif fields:
                yield {headers[k]: v for k, v in fields.items() if k in headers}


def valid_price(price):
    return (type(price) in (float, int) and math.isfinite(price) and
            0 < price < 100 and round(price, 3) == price)


def prices(rows, fuel, today):
    column = BOOKS[fuel][1]
    areas = {mapping[fuel] for mapping in AREAS.values()}
    found = {}
    for row in rows:
        area = row["Geographic_Area"]
        if area not in areas or fuel == "gasoline" and row["Grade"] != "Regular":
            continue
        serial = int(row["Date"])
        day = date(1899, 12, 30) + timedelta(days=serial)
        if day.weekday() != 0 or not 0 <= (today - day).days <= MAX_DAYS:
            continue
        if area in found and found[area][0] > day:
            continue
        # A withheld or blank latest price must not be silently replaced by an
        # older row from the same workbook. Only an explicitly dated cache may apply.
        price = None
        try:
            value = float(row[column])
            rounded = round(value, 3)
            if valid_price(rounded) and abs(rounded - value) < 1e-7:
                price = rounded
        except (KeyError, TypeError, ValueError):
            pass
        if area in found and found[area][0] == day and found[area][1] != price:
            raise ValueError("Conflicting fuel prices for one reported week")
        found[area] = day, price
    return {area: (day.isoformat(), price) for area, (day, price) in found.items() if price is not None}


def validate(data):
    if (set(data) != {"source", "url", "cities"} or data["source"] != SOURCE or
            data["url"] != URL or set(data["cities"]) != AREAS.keys()):
        raise ValueError("Unexpected fuel source or cities")
    for city, items in data["cities"].items():
        if set(items) != BOOKS.keys():
            raise ValueError("Unexpected fuel types")
        for fuel, item in items.items():
            if item is None:
                continue
            if (set(item) != {"area", "date", "price", "checked", "cached"} or
                    item["area"] != AREAS[city][fuel] or type(item["cached"]) is not bool
                    or not valid_price(item["price"])):
                raise ValueError("Unexpected fuel benchmark")
            checked = datetime.fromisoformat(item["checked"])
            day = date.fromisoformat(item["date"])
            if (checked.utcoffset() != timedelta(0) or day.weekday() != 0 or
                    day.isoformat() != item["date"] or not 0 <= (checked.date() - day).days <= MAX_DAYS):
                raise ValueError("Unexpected benchmark date")


def update(previous, get=fetch, now=None):
    now = now or datetime.now(timezone.utc)
    output = dict(source=SOURCE, url=URL, cities={city: {} for city in AREAS})
    try:
        validate(previous)
        cached = previous["cities"]
    except FAILURES:
        cached = {}
    for fuel, (name, _) in BOOKS.items():
        try:
            fresh = prices(sheet(get(URL + "includes/" + name)), fuel, now.date())
        except FAILURES as exc:
            print(f"EIA {fuel} unavailable ({type(exc).__name__})")
            fresh = {}
        for city, mapping in AREAS.items():
            area = mapping[fuel]
            old = cached.get(city, {}).get(fuel)
            quote = None
            if (old and datetime.fromisoformat(old["checked"]) <= now
                    and (now.date() - date.fromisoformat(old["date"])).days <= MAX_DAYS):
                quote = dict(old, cached=True)
            if area in fresh and (not quote or fresh[area][0] >= quote["date"]):
                day, price = fresh[area]
                quote = dict(area=area, date=day, price=price, checked=now.isoformat(timespec="seconds"),
                             cached=False)
            output["cities"][city][fuel] = quote
    validate(output)
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="Validate the stored snapshot offline")
    args = parser.parse_args()
    if args.check:
        data = json.loads(OUT.read_bytes())
        validate(data)
    else:
        try:
            previous = json.loads(OUT.read_bytes())
        except (OSError, ValueError):
            previous = {}
        data = update(previous)
        OUT.write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")
    for city, items in data["cities"].items():
        print(city, *(f"{fuel} {q['area']} {q['date']} ${q['price']:.3f}" + (" cached" if q["cached"] else "")
                      if q else f"{fuel} unavailable" for fuel, q in items.items()))


if __name__ == "__main__":
    main()
