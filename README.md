# CityScope

Explore public 311 service requests in Washington, DC, El Paso, Austin and San Francisco. See where reports concentrate, which services are changing and how two cities compare over the same dates.

[Open CityScope](https://ivangris.github.io/ai-evaluation-lab/) · [El Paso map](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso#map) · [Compare El Paso with Austin](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&against=austin#compare) · [Download source](https://github.com/ivangris/ai-evaluation-lab/archive/refs/heads/main.zip)

![CityScope in Washington, DC, with service totals, request density and a comparison with the previous month](docs/cityscope.png)

## Working with a report

- Select a city, then a reporting period of 2–90 days. Dates are local to the reporting city. The previous period covers the same number of days immediately before it.
- Filter by service group, individual city service or status. Open a map cell or cluster for its service breakdown. Heat intensity scales with the visible area, so use the counts to compare locations.
- Compare any two cities. The share chart divides each interval by that city's total for the period. Service group shares show the composition of requests. Neither measure adjusts for population.
- Copy the URL to share the selected cities, filters and rolling reporting window. Export CSV saves the currently selected report by city, date and service, with status counts and map coverage.

## Data and limits

The map and reports use 180 days ending on the latest common reporting day before today. A scheduled [GitHub Actions workflow](.github/workflows/pages.yml) requests a new snapshot daily at 16:27 UTC. It verifies all four feeds, runs unit and browser tests, then deploys to Pages. A failed refresh leaves the previous deployment in place. The checked-in data is a reproducible starting snapshot. The deployed files advance independently.

While the dashboard is visible, the separate citywide badge checks a public count endpoint at launch and every five minutes. DC and El Paso count reports created today. Austin and San Francisco show the latest day available in a six-day window. The badge excludes dashboard filters. The daily reports work even if a browser cannot reach a city service.

Requests are published records and may include repeat reports, transfers or duplicates. All case statuses describe the selected creation dates as of the last refresh. A newly created case has less time to close. A closed record does not establish whether a problem was fixed. The number still open from a particular period excludes older open requests. A city’s publication practices and taxonomy affect these metrics.

| City | Public source | Interpretation |
| --- | --- | --- |
| Washington, DC | [Office of Unified Communications](https://catalog.data.gov/dataset/311-city-service-requests-in-2026) · [annual layers](https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/ServiceRequests/FeatureServer) | Retains reported rows including sample and test service types. Closed includes transfers marked closed. |
| El Paso | [City of El Paso GIS, EP311](https://gis.elpasotexas.gov/accela/rest/services/311/Requests/FeatureServer/0) | Uses 11 [recognized municipal categories](scripts/cities/elpaso.py) to exclude malformed entries. Completed maps to closed. Cancelled and duplicate map to other. No completion time is provided. |
| Austin | [Austin 311 Public Data](https://data.austintexas.gov/Utilities-and-City-Services/Austin-311-Public-Data/xwdj-i9he) | Incomplete closures count as closed. Duplicates follow the recorded disposition. |
| San Francisco | [DataSF 311 Cases](https://data.sf.gov/City-Infrastructure/311-Cases/vw6y-z8j6) | Uses requested date and published status description. |

[Grouping rules](scripts/refresh_cities.py) assign each city service label to one of 12 broad groups. Services without a match go to Other services. A zero can reflect differences in what each agency publishes. Service labels remain available in the single-city view and CSV. CityScope publishes counts by local date, service and approximately 500 m grid cell. Addresses, names, descriptions, individual coordinates and request IDs are excluded. Missing or outlying locations remain in the report totals.

## Run locally

Install Node.js 22.19+ or 24 LTS. The included snapshot and maps need no credentials.

```sh
npm ci
npm run dev
```

Open the loopback address printed by Vite. Use `npm run build` and `npm run preview` for the production dashboard. A static host can serve the contents of `output/city/` from a subdirectory. For local development, a browser may restrict the separate live count. The bundled reports are independent of it.

Python 3.11+ with system time zone data is needed to refresh or verify. If the system has no IANA database, install it with `python -m pip install tzdata`. The refresh replaces the bundled data with the latest common period. Skip it to verify the original snapshot.

```sh
npm run refresh
npm run verify
npx playwright install chromium
npm run smoke
npm run stage:pages
```

The [offline validator](scripts/check_city_data.py) checks dates, coordinates, status totals, source labels and privacy restrictions. [Browser tests](scripts/city-smoke.mjs) use controlled count responses and the actual local report bundles. The release also verifies the archived project.

## Map and source credits

© District of Columbia, Office of Unified Communications, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). City data has been grouped, spatially aggregated and reformatted. El Paso, Austin and San Francisco data remain subject to their respective providers' terms. No endorsement is implied.

Street, park, water and label layers © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), extracted from the [Protomaps basemap](https://docs.protomaps.com/basemaps/downloads) of December 26, 2026. The map extracts are shared under the ODbL, separate from the application code. To regenerate them, pass a current [planet build URL](https://maps.protomaps.com/builds) to `node scripts/basemaps.mjs URL`. Map assets are self-hosted and refresh separately from requests.

CityScope code and original materials © 2026 Ivan Gris, [MIT](LICENSE). [Third-party notices](https://ivangris.github.io/ai-evaluation-lab/notices.txt).

## Separate archive

[AI Evaluation Lab](https://ivangris.github.io/ai-evaluation-lab/lab/) · [Original project, documentation and local model setup](LAB.md)
