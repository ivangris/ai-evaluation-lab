"""Validate curated event metadata and the publication-index parser without network access."""
from datetime import date
import json
from pathlib import Path
from urllib.parse import urlsplit
from notices import check, parse

directory = Path(__file__).resolve().parents[1] / 'city/public/context'
events = json.loads((directory / "events.json").read_bytes())
seen = set()
for e in events:
    assert set(e)=={'city','start','end','title','detail','url','source','kind','services'}
    assert e['city'] in {'elpaso','austin','sf','dc','houston'}
    assert e['kind'] in {'policy','closure','weather','news'}
    assert 0 <= (date.fromisoformat(e['end']) - date.fromisoformat(e['start'])).days < 90
    assert isinstance(e['services'],list)
    assert all(isinstance(x,str) and 0<len(x)<450 and '<' not in x for x in
               [*e['services'], e['title'],e['detail'],e['source']])
    target=urlsplit(e['url'])
    assert target.scheme=='https' and target.netloc and not target.username
    key=(e['city'],e['start'],e['url'])
    assert key not in seen
    seen.add(key)
check(json.loads((directory / 'notices.json').read_bytes()))
fixture = """<div class="NewsContainer"><h3>Holiday closures</h3><p class="deptDate">Dec 1, 2026</p>
<a href="/assets/Press-Releases/Schedule.pdf">PDF</a></div>"""
records=list(parse('Sun Metro',fixture))
check(records)
assert records[0]['published']=='2026-12-01' and records[0]['topic']=='Calendar'
assert not list(parse('Sun Metro',fixture.replace('Holiday closures','Book fair')))
print(f"Verified {len(events)} dated notices and events plus the official announcement index.")
