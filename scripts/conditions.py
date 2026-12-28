"""Build optional public NOAA wind observations and seasonal precipitation categories."""
import json
import math
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timezone, timedelta
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from weather import STATIONS, OUT, MANIFEST

DEST = OUT.with_name("conditions.json")
WIND = "https://www.ncei.noaa.gov/access/services/data/v1?"
SEASONS = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/cpc_sea_precip_outlk/MapServer"
SITES = {"elpaso": (-106.394,31.818), "dc": (-77.01,38.9), "austin": (-97.742,30.306),
         "sf": (-122.438,37.756), "houston": (-95.385,29.795)}
CODES = ('JFM','FMA','MAM','AMJ','MJJ','JJA','JAS','ASO','SON','OND','NDJ','DJF')
LABELS = {"Above":"Wetter favored", "Below":"Drier favored", "EC":"Equal chances"}


def station(city):
    # Downtown SF lacks consistent wind readings. Use the airport and label it separately.
    return ("USW00023234","San Francisco International Airport") if city=="sf" else STATIONS[city]


def get(url):
    with urlopen(Request(url, headers={"User-Agent": "CityScope/1.0"}),timeout=18) as r:
        return json.load(r)


def wind(city, end, prior):
    sid, name = station(city)
    first = "2025-04-01" if city=="elpaso" else "2026-01-01"
    url = WIND + urlencode(dict(dataset="daily-summaries", stations=sid, dataTypes="WSF2",
                               startDate=first, endDate=end, units="standard", format="json"))
    try:
        series = {}
        for row in get(url):
            if row["STATION"] != sid or not first <= row["DATE"] <= end or not row.get("WSF2"):
                continue
            day = date.fromisoformat(row["DATE"]).isoformat()
            mph = float(row["WSF2"])
            if math.isfinite(mph) and 0 <= mph <= 250:
                series[day] = mph
        if not series:
            raise ValueError("missing wind readings")
        return dict(name=name, url=url, speeds=series)
    except Exception as ex:
        print(city, "wind unavailable", type(ex).__name__)
        return prior.get("wind")


def season(city, layer):
    x,y = SITES[city]
    params = dict(geometry=f"{x},{y}",geometryType="esriGeometryPoint", inSR=4326,
                  outFields="fcst_date,cat,valid_seas",returnGeometry="false",f="json")
    v = get(f"{SEASONS}/{layer}/query?" + urlencode(params))
    if len(v['features']) != 1:
        raise ValueError("ambiguous seasonal outlook")
    row = v['features'][0]['attributes']
    code, year = row['valid_seas'].split()
    start = date(int(year),CODES.index(code)+1,1)
    issued = datetime.fromtimestamp(row["fcst_date"]/1000,timezone.utc).date()
    # A winter season crossing Jan 1 may use its ending year.
    if (start-issued).days>420 and code in ('NDJ','DJF'):
        start=start.replace(year=start.year-1)
    if not -31 <= (start-issued).days <= 420:
        raise ValueError("invalid outlook dates")
    return dict(start=start.isoformat(),issued=issued.isoformat(),category=LABELS[row["cat"]],layer=layer)


def update():
    prev = json.loads(DEST.read_bytes()) if DEST.exists() else {}
    end = json.loads(MANIFEST.read_bytes())["end"]
    today = datetime.now(timezone.utc).date()
    def build(city):
        old = prev.get(city,{})
        records = []
        for layer in (0,3,6,9):
            cached = next((v for v in old.get("seasons",[]) if v["layer"]==layer), None)
            try:
                if cached and 0 <= (today-date.fromisoformat(cached['issued'])).days < 17:
                    val = cached
                else:
                    val = season(city,layer)
            except Exception as ex:
                print(city,"outlook unavailable",layer,type(ex).__name__)
                val = cached
            if val and 0 <= (today-date.fromisoformat(val["issued"])).days < 45:
                records.append(val)
        # Do not combine different forecast cycles.
        records=[v for v in records if v["issued"]==max(r["issued"] for r in records)]
        return city,dict(wind=wind(city,end,old),seasons=records)
    with ThreadPoolExecutor(max_workers=5) as pool:
        data=dict(pool.map(build,SITES))
    check(data)
    DEST.write_text(json.dumps(data,indent=2,sort_keys=True)+"\n",encoding="utf-8")


def check(data):
    assert set(data)==set(SITES)
    for city,v in data.items():
        assert set(v)=={"wind","seasons"}
        assert len(v["seasons"])<=4
        for r in v['seasons']:
            assert set(r)=={"category","layer","issued","start"}
            assert r['category'] in LABELS.values() and r["layer"] in (0,3,6,9)
            date.fromisoformat(r['start'])
            date.fromisoformat(r['issued'])
        w=v["wind"]
        if w:
            assert set(w)=={"name","url","speeds"} and w["name"]==station(city)[1]
            assert w["url"].startswith(WIND) and station(city)[0] in w["url"]
            assert all(date.fromisoformat(day) and 0<=mph<=250 for day,mph in w['speeds'].items())
        print(city,len(w['speeds']) if w else 0,"wind observations,",len(v['seasons']),"seasonal outlooks")


if __name__=="__main__":
    if "--check" in sys.argv:
        check(json.loads(DEST.read_bytes()))
    else:
        update()
