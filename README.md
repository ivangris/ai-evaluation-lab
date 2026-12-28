# CityScope

Explore public 311 service requests in El Paso, Houston, Austin, Washington, DC and San Francisco. See where reports concentrate, which services are changing and how two cities compare over the same dates.

[Open CityScope](https://ivangris.github.io/ai-evaluation-lab/) · [Plan ahead](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&view=week#insights) · [El Paso districts](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&district=8#districts) · [Compare Houston with Austin](https://ivangris.github.io/ai-evaluation-lab/?city=houston&against=austin&unit=per10k#compare) · [Download source](https://github.com/ivangris/ai-evaluation-lab/archive/refs/heads/main.zip)

![El Paso council district map and changes in District 8 compared with the other seven districts](docs/districts.png)

CityScope opens in dark mode. The sun or moon button switches themes and saves your choice in this browser. Select the citywide count to see its reporting day, local check time and how it relates to the dashboard dates. **Data sources** lists the coverage of the underlying snapshot.

## Recurring hotspots

[Play the El Paso noise timeline](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&history=2026&zone=5&cell=80-51&service=Noise+Complaint&month=2026-06#hotspots). Click a marker or a ranked location to pin its history. Press **Play** to see the map change each month, or choose a month on the chart. Click a daily bar to open the same service and date for the district or city. Copy the URL to share the selection. **Export CSV** includes every month, including zeros, for the qualifying cells and any selected exception.

![Noise reports in a 500 meter square near Tierra Humeda, with June 2026 selected](docs/hotspots.png)

- The default ranks locations with the same service in at least three distinct calendar months over the latest twelve months. Months need not be consecutive. The full history starts in April 2025 for El Paso and January 2026 elsewhere. Partial months have striped bars.
- The [ranking](city/recurrence.ts) counts one representative service per square, first by months with reports, then by total volume, then alphabetically. Filter a service to follow it across all cells. Monthly playback holds the markers' scale constant. The selected ring stays visible during quiet months.
- A square can span several blocks or cross a council boundary. District filters use the original request locations. Labels identify nearby places. Repeated reports may describe one incident or several, and reports entered at a common location can form a hotspot.

## Council districts

[Open the El Paso map](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso#districts) and select a polygon, a numbered marker or a district button. The initial selection is the district with the most matching reports. Map shading represents volume. **Local requests** shows the selected district’s approximate 500 m cells. A comparison export identifies the district and the other seven districts separately.

- A service can rise in a district while falling elsewhere. CityScope looks for opposite directions among services with at least five previous reports on each side and a change of at least three in the district. It highlights the largest local change by count. [District 8 potholes](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&district=8&service=Pothole&on=2026-11-27&until=2026-12-26#districts) is one example.
- **Higher local share** ranks services by the difference in percentage points between the local service share and the other districts’ share. Each denominator includes all services for the selected status in that area. The trend chart’s Share option instead divides each interval by that area's total for the period.
- If the history is too short for a full previous period, district totals still cover the complete selection. Changes compare the last two equal windows of up to 30 days within that selection, with dates shown. Windows shorter than seven days are skipped in this fallback.

The [official El Paso district map](https://gis.elpasotexas.gov/accela/rest/services/311/RepresentativeDistricts/MapServer/0) is pinned to its December 27, 2026 snapshot for consistent historical geography. The [spatial join](scripts/districts.py) uses each original point before gridding, preserving separate counts where a grid cell straddles two districts. Missing, outside and ambiguous locations remain in citywide totals and are excluded from both district comparisons. To adopt a new boundary vintage, review the change from `python scripts/districts.py --refresh`, then rebuild all request data.

**District comparison** ranks each district against the other seven combined. Select a row to return to the map. Demand uses [2020 Census block population estimates](docs/DISTRICTS.md) for the pinned boundaries. Closed share counts completed requests out of all requests created in the selected period and service, including cancelled and duplicate reports in the denominator. Differences can reflect reporting access, service mix or how long the requests have had to close. [Explore District 5 noise reports](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&district=5&service=Noise+Complaint&on=2026-01-01&until=2026-12-26#districts).

## Investigate and plan

**Insights** opens on **What changed**. The service menu puts the five most reported services first and includes the full catalog. Rankings use the selected period, or the last 90 days for planning. If reports for the leading service move in the opposite direction to the other services combined, the summary shows both changes. The largest changes show which services contributed to an increase or decrease. Click a service, day, district or timeline item to inspect the underlying reports. Weather and calendar matches are context. They cannot identify what caused an individual report.

- [Next 7 days](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&view=week#insights) starts tomorrow in the city's time zone. Select a bar to see the eight earlier matching weekdays behind its estimate and inspect their maps. Each week is forecast from a fixed 56-day window. A replay of the last eight weeks preserves the reporting delay and compares daily mean absolute error against one unadjusted training-window average. The forecast is withheld for sparse, short or stale histories. Weather and holiday effects are shown separately to avoid double counting.
- [Seasons & holidays](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&view=season&service=Noise+Complaint#insights) projects the next 12 months from daily averages of complete prior occurrences of the same calendar month. Click a bar to inspect the years available. Holidays use celebration dates, including July 4 even if offices observed the holiday on another day. Each historical event uses four earlier matching weekdays within eight weeks, excluding listed events and observed federal holidays. Pick a holiday from the menu for average counts and the individual years. **How the dates compare** lists the four dates used for each year. Each map pairs the holiday with the closest of those days. Histories often contain just one or two years.
- [After rain](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&view=rain&service=Pothole#insights) appears only for selected road, drainage, flooding and vegetation services. Choose a future date and a precipitation threshold. The summary highlights the day with the most increases, breaking ties by the average difference. It needs a positive mean and an increase in more than half of the matches. Compare every follow-up day together. Expand an event to map the actual report dates. Planning always uses all dispositions for the current service or group.
- [Plan field visits](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&service=Pothole&plan=1#map) opens beside **Top services** on Overview and Map, or above the content on a phone. It starts with an eligible service and offers a menu of services with open, mapped reports. Under **Nearby stops** each group starts at a busy cell and draws nearby cells within a mile, up to the chosen stop limit. Select a starting point or let the [visit planner](city/fieldPlan.ts) choose. It minimizes straight-line distance through those centers with no return leg. You can export the grid order without sending anything to a routing provider.

### Compare driving routes

1. Select **Plan field visits** in El Paso, choose **Pothole** and pick an area with two or more nearby stops. Choose the starting stop, then select **Compare driving routes**.
2. Compare the original grid order or **Most reports first** with a route optimized for driving time or mileage. Click either result to see its road map, leg estimates and the distance between each cell center and the road. Export both orders and the signed differences as CSV. The screen compares rounded totals. The CSV retains more precision.
3. Both routes start at the same stop. The [optimizer](city/drivePlan.ts) finds the lowest total cost among all orders for those stops with no fixed finish or return. It uses directed road legs from [OSRM](https://project-osrm.org/docs/v26.4.0/http/). Mileage optimization minimizes the sum of those suggested leg distances. One-way streets can make the reverse trip different. Either measure can increase while the other improves.

Routing is opt-in. Only approximate 500 m cell centers are sent as route inputs. The [FOSSGIS service](https://routing.openstreetmap.de/about.html) logs requests, requires attribution and permits light use up to one request per second. It uses [OpenStreetMap data](https://www.openstreetmap.org/copyright). The browser spaces calls, reuses recent responses and keeps the grid available if routing fails. Use a dedicated instance for fleet-scale use.

The estimates exclude live traffic, trips to and from a depot, work at the site and staff schedules. Multiple reports can describe one issue. Confirm actual work sites, access and open status before dispatch. Compare logged drives over similar shifts to measure realized savings.

### Plan all open stops

Open [El Paso potholes](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&service=Pothole&plan=all#map) or choose **All open stops**. The selected dates filter when the reports were created. In Map explorer you can also choose **Full history** under **Created**. A 500 m grid cell with multiple open reports counts as a single visit. The CSV includes each route in order and accounts separately for unmapped reports or cells without a connected road point within 350 m. Switch to **All grid centers** to see those cells. The route can span multiple shifts. The eight-stop pages are for inspecting parts of that same continuous itinerary.

The [full planner](city/tour.ts) starts both orders at the busiest cell. The benchmark prioritizes the number of open reports, breaking ties by nearest straight-line distance. The alternative chooses nearby stops and reverses portions of the order to shorten it. CityScope measures both orders and keeps the shorter one. This heuristic has no global optimality guarantee. The benchmark is a comparison rule. It does not describe municipal operations.

For El Paso, the browser runs [A* searches](city/network.ts) over a local directed road graph to measure each leg. The network contains the largest strongly connected component of the extract, with one-way rules and exclusions for restricted access. Nominal road speeds range from 10 to 55 mph and are capped by lower numeric posted limits. Traffic signals, turn restrictions, vehicle clearances, state-line crossings, live traffic, depots and work time are outside this estimate. For the other cities, or when the local graph is unavailable, full itineraries show straight-line distances only. **Nearby stops** supports opt-in road estimates in all five cities.

The [El Paso road graph](city/public/streets/elpaso-roads.bin) is a derived database © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), distributed under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). It is a gzip-compressed JSON file. Nodes store alternating longitude and latitude in millionths of a degree. Edges store zero-based origin and destination indices, meters and seconds. Use `python scripts/elpaso_roads.py` to validate it offline. To rebuild from a current regional extract, install Python requests and run `python scripts/elpaso_roads.py --refresh`. This manual step is separate from daily 311 updates.

### Estimate fuel

Choose regular gasoline or on-highway diesel and enter a vehicle's miles per US gallon. The initial 15 MPG is an editable assumption. The browser remembers fuel type and mileage by city and service. The [daily update](scripts/fuel.py) reads [EIA weekly retail prices](https://www.eia.gov/petroleum/gasdiesel/) including taxes. El Paso uses Texas regular gasoline and Gulf Coast diesel. Each rate shows its own geography and date. Enter a local price to override it. Rates older than 14 days are hidden.

Estimated gallons saved equal the difference in unrounded road miles divided by assumed MPG. Multiplying by dollars per gallon gives the estimated fuel cost difference. Estimates exclude idling, labor and other operating costs. CSV savings are signed, so a route with more driving can show additional fuel. No fuel estimate is made for straight-line plans.

### Forecast vs. actual

In **Next 7 days**, open the saved estimates to see when the forecast was issued and the last day of input data. The daily [recorder](scripts/record-forecasts.mjs) freezes one set of predictions per local day for each eligible city total and service. It never fills missed issue dates. Later refreshes can revise the visible planning estimate. The first complete snapshot covering a target day supplies its fixed actual count, including zero for a service with no reports. Late revisions can differ from that snapshot.

Once outcomes arrive, choose a horizon from one to seven days ahead. Each date counts once for that horizon. The gap is actual minus forecast. Average absolute error tells you how far off forecasts were, while the signed average shows whether actual counts tended to run above or below estimates. Both use up to 28 recent verified dates and unrounded values. Click a date for its map. The historical replay is separate from these results.

The daily job merges [published forecasts](https://ivangris.github.io/ai-evaluation-lab/context/predictions.json) with a cached copy before appending. Conflicting records or unavailable history stop publication. Only the initial release can start from a fresh single issue on a missing page. For a local fork, change the published URL in the recorder before enabling Actions. Local `npm run refresh` appends to your local file and `npm run verify` checks it offline.

### Forecasts and observations

The daily refresh downloads public data without keys. The application uses static files for demand estimates and hides expired weather forecasts.

- [National Weather Service](https://www.weather.gov/documentation/services-web-api) hourly forecasts cover complete local days available near each city center. The displayed values are peak hourly precipitation chance and maximum sustained wind. Amounts use [grid forecast](https://weather-gov.github.io/api/gridpoints) windows. The low estimate counts only windows entirely within the day. The high estimate includes all overlapping windows. The rain scenario can preselect a day only if the low estimate reaches the threshold. Hourly chance by itself cannot establish an amount. A forecast older than 36 hours is hidden.
- [NOAA Climate Prediction Center](https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/cpc_sea_precip_outlk/MapServer) precipitation categories describe three-month totals at the city point. Four non-overlapping windows cover roughly a year. These outlooks cannot predict a specific storm date. [NOAA daily summaries](https://www.ncei.noaa.gov/pub/data/cdo/documentation/GHCND_documentation.pdf#page=6) provide the fastest two-minute wind in mph at the named weather station. Recent observations can lag.
- The [rain analysis](city/weatherLag.ts) uses the full published history. It pairs each qualifying rain event with the nearest earlier dry spell on matching weekdays within eight weeks. It requires four previous days under the threshold and five observed zeros for the dry comparison. Weeklong vegetation comparisons require nine dry days. The algorithm skips incomplete, overlapping and holiday windows. Five pairs are required for a summary. A single gauge can miss local storms.

### Time to close

Austin, Houston, San Francisco and Washington, DC publish timestamps for administrative closure. Expand **Time to close** in their historical insights. Comparisons appear when both cities have usable data. El Paso lacks a completion timestamp.

[Closure percentiles](city/durations.ts) use the interval containing the nearest rank, with the upper boundary included. The snapshot stores grouped durations by creation date and service, separately from map locations. The measured count excludes missing or negative elapsed times. Recent cohorts have less follow-up. A closure can represent a transfer or duplicate and cannot establish the time of first response or repair.

## Comparing cities

Choose **Count** or **Per 10,000 residents**. Each rate equals matching requests × 10,000 ÷ the [July 1, 2025 Census place estimate](https://www.census.gov/data/datasets/time-series/demo/popest/2020s-total-cities-and-towns.html) for that city. All five use the same [vintage and city-limit geography](city/population.ts). The rate covers the selected dates without annualization. Closure percentages and raw map counts retain their original units. The CSV includes the population and rate alongside counts. Population adjusts for size only. Reporting access, duplicates, visitors and service availability can change the results.

The comparison flags opposite rankings by volume and per-resident rate. [Houston and Austin in 2026](https://ivangris.github.io/ai-evaluation-lab/?city=houston&against=austin&unit=per10k&on=2026-01-01&until=2026-12-26#compare) illustrate why both are useful.

## Working with a report

- Overview and Map explorer use 2–90 days with a matching earlier period. Insights, Districts and Compare cities offer 1–366 days and a 2026 shortcut through the latest complete common date, capped at December 31. Dates are local to the reporting city. The previous period covers the same number of days immediately before it.
- Filter by service group, individual city service or status. Open a map cell or cluster for its service breakdown. Heat intensity scales with the visible area, so use the counts to compare locations.
- Compare any two cities. The share chart divides each interval by that city's total for the period. Service group shares show the composition of requests. Use the population toggle to compare rates.
- Copy the URL to share the selected cities, filters and rolling reporting window. Export CSV saves the currently selected report by city, date and service, with status counts and map coverage.

## Explore a finding

CityScope opens in El Paso. In each city, select a highlight to open **Insights** with the service and dates already set. Switch between the two map periods, zoom to the busiest grid cell, or pick a day in the volume chart. Use **Custom dates** for 1–366 days in the available history. The comparison can use the immediately preceding period, an earlier period beginning on the same weekday, a year earlier where available, or a custom earlier start. Both windows have the same length and cannot overlap.

- [Traffic signals](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&service=Traffic+Signal#insights) tracks the latest 30 days. Rises and drops rank by the change in count among services with at least five reports in each period and an absolute change of three or more.
- [July 4 noise complaints](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&service=Noise+Complaint&on=2026-07-04&vs=2025-07-04#insights) compares two specific dates. An annual highlight requires the two highest daily counts for a service to fall on the same calendar date in different years, with at least eight reports on each day.
- [January 26 potholes](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&service=Pothole&on=2026-01-26&vs=weekdays#insights) includes the preceding three days of precipitation. Monthly patterns rank only complete months. Wettest-month rankings also require complete station coverage.
- [Code enforcement and vegetation](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso&service=Overgrown+Grass%2FWeeds%2FTrash&on=2025-09-01&until=2025-09-28&vs=previous#insights) compares the 28 days before a change with the 28 days beginning on its date. Each contains four of each weekday. The service includes trash. Counts can change with reporting behavior, weather or city operations, so the difference cannot establish a policy effect.

Insights combines the selected city's published requests with [ACIS observations](https://docs.rcc-acis.org/acisws/) from one station per city and [federal observances](https://www.opm.gov/policy-data-oversight/pay-leave/federal-holidays/). The El Paso station also has [NOAA 1991–2020 monthly normals](https://www.ncei.noaa.gov/access/us-climate-normals/). Local rainfall can differ from the station. Trace readings cannot qualify as dry comparisons. For periods of 14 days or longer, the weekday adjustment weights each earlier weekday average by its frequency in the selected period.

The [local timeline](city/public/context/events.json) contains selected events with dated sources. Separate daily checks of [El Paso](https://www.elpasotexas.gov/news) and [Sun Metro](https://sunmetro.net/about/news-releases) add relevant press links by publication date. These indexes have limited coverage. Weather and notice outages use available cached records. Missing weather is never treated as zero. Timeline maps show reports during the listed dates across the selected area and service. They cannot identify which reports relate to an event.

## Data and limits

All cities share a recent 180-day window ending on the latest common reporting day before today. Contiguous historical files extend coverage to January 1, 2026 across all five cities and April 1, 2025 in El Paso. A scheduled [GitHub Actions workflow](.github/workflows/pages.yml) requests a new snapshot daily at 16:27 UTC. It verifies all five feeds, runs unit and browser tests, then deploys to Pages. A failed refresh leaves the previous deployment in place. The checked-in data is a reproducible starting snapshot. The deployed files advance independently.

Houston shows a dated daily count from its published export. For the other cities, the separate citywide badge checks a public count endpoint at launch and every five minutes while the dashboard is visible. It also checks at the city’s local midnight and when the tab becomes visible again. DC and El Paso count reports created today. Austin and San Francisco show the latest day available in a six-day window. The badge excludes dashboard filters. The daily reports work even if a browser cannot reach a city service.

Requests are published records and may include repeat reports, transfers or duplicates. All case statuses describe the selected creation dates as of the last refresh. A newly created case has less time to close. A closed record does not establish whether a problem was fixed. The number still open from a particular period excludes older open requests. A city’s publication practices and taxonomy affect these metrics.

| City | Public source | Interpretation |
| --- | --- | --- |
| Washington, DC | [Office of Unified Communications](https://catalog.data.gov/dataset/311-city-service-requests-in-2026) · [annual layers](https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/ServiceRequests/FeatureServer) | Retains reported rows including sample and test service types. Closed includes transfers marked closed. |
| El Paso | [City of El Paso GIS, EP311](https://gis.elpasotexas.gov/accela/rest/services/311/Requests/FeatureServer/0) | Uses 11 [recognized municipal categories](scripts/cities/elpaso.py) to exclude malformed entries. Completed maps to closed. Cancelled and duplicate map to other. No completion time is provided. |
| Houston | [Houston 311 daily export](https://my311.houstontx.gov/servicerequestdata.html) | Local creation date and Incident Case Type. Counts each case ID once. Resolved is closed, Active is open and Cancelled or conflicting states are other. Cases with inconsistent locations are excluded from maps. |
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

The [offline validator](scripts/check_city_data.py) checks dates, coordinates, status totals, source labels and privacy restrictions. [Browser tests](scripts/city-smoke.mjs) use controlled live counts, road responses and forecast outcomes with the actual local report bundles. No automated tests call the shared routing service. The release also verifies the archived project.

## Map and source credits

© District of Columbia, Office of Unified Communications, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). City data has been grouped, spatially aggregated and reformatted. El Paso, Austin and San Francisco data remain subject to their respective providers' terms. No endorsement is implied.

Street, park, water and label layers © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/), extracted from the [Protomaps basemap](https://docs.protomaps.com/basemaps/downloads) of December 26, 2026. The map extracts are shared under the ODbL, separate from the application code. To regenerate them, pass a current [planet build URL](https://maps.protomaps.com/builds) to `node scripts/basemaps.mjs URL`. Map assets are self-hosted and refresh separately from requests.

CityScope code and original materials © 2026 Ivan Gris, [MIT](LICENSE). [Third-party notices](https://ivangris.github.io/ai-evaluation-lab/notices.txt).

## Separate archive

[AI Evaluation Lab](https://ivangris.github.io/ai-evaluation-lab/lab/) · [Original project, documentation and local model setup](LAB.md)
