"""Read publication metadata from public El Paso and Sun Metro release indexes."""
from datetime import date, datetime
import html
from http.client import HTTPException
import json
from pathlib import Path
import re
from urllib.parse import urljoin, urlsplit
from urllib.request import Request, urlopen

FILE = Path(__file__).resolve().parents[1] / "city/public/context/notices.json"
SOURCES = {
    "City of El Paso": "https://www.elpasotexas.gov/news",
    "Sun Metro": "https://sunmetro.net/about/news-releases",
}
TOPICS = {
    "Weather": r"\b(?:rain|rains|storm|flood|flooding|snow|freez\w*|wind|monsoon|severe weather|winter weather)\b",
    "Calendar": r"\b(?:holiday|holidays|thanksgiving|christmas|closures|offices closed|memorial day|juneteenth|labor day)\b",
    "Roads": r"\b(?:street|road|signals?|traffic|potholes?|intersection|sidewalks?|streetlights?|solar lights|roadway|lights)\b",
    "Waste": r"\b(?:trash|garbage|pickup|recycling|litter|dumping|landfill|waste|weeds?|grass|brush|cleanup|graffiti)\b",
    "Noise": r"\b(?:fireworks|noise|sound ordinance)\b",
}
def parse(source, text):
    home = SOURCES[source]
    found = 0
    for chunk in text.split('class="NewsContainer"')[1:]:
        name = re.search(r'<h3>([^<]+)</h3>', chunk)
        stamp = re.search(r'class="deptDate">[^<]*?([A-Za-z]{3} \d{1,2}, \d{4})</p>', chunk)
        link = re.search(r'href="(/assets/Press-Releases/[^"<>]+\.pdf)"', chunk, re.I)
        if not (name and stamp and link):
            continue
        found += 1
        title = " ".join(html.unescape(name.group(1)).split())
        topic = next((t for t,pattern in TOPICS.items() if re.search(pattern, title, re.I)),None)
        if topic and len(title) <= 160:
            yield dict(title=title, source=source, topic=topic, url=urljoin(home,link.group(1)),
                       published=datetime.strptime(stamp.group(1),'%b %d, %Y').date().isoformat())
    if not found:
        raise ValueError('No dated links')

def check(data):
    for item in data:
        url = urlsplit(item['url'])
        assert url.scheme == 'https' and url.netloc == urlsplit(SOURCES[item['source']]).netloc
        assert url.path.lower().startswith('/assets/press-releases/') and url.path.lower().endswith('.pdf')
        assert item['topic'] in TOPICS and 0 < len(item['title']) <= 160
        date.fromisoformat(item['published'])
    assert len({row['url'] for row in data}) == len(data)

def run():
    FILE.parent.mkdir(exist_ok=True)
    rows = {v['url']: v for v in json.loads(FILE.read_bytes())} if FILE.exists() else {}
    for source,home in SOURCES.items():
        try:
            req = Request(home,headers={'User-Agent':'CityScope/1.0 public press index'})
            with urlopen(req, timeout=18) as response:
                latest = list(parse(source, response.read(1_000_000).decode('utf8')))
            check(latest)
            rows.update({item['url']:item for item in latest})
            print(source,len(latest),'matching notices')
        except (OSError,ValueError,AssertionError,HTTPException) as e:
            print('Retaining checked press links for',source,type(e).__name__)
    data = sorted(rows.values(),key=lambda v:v['published'],reverse=True)[:80]
    check(data)
    FILE.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n', encoding='utf8')
if __name__=='__main__':
    run()
