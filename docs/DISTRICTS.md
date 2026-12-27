# El Paso district comparisons

[Open the district map](https://ivangris.github.io/ai-evaluation-lab/?city=elpaso#districts)

## Geography and resident estimates

The [city’s EP311 council map](https://gis.elpasotexas.gov/accela/rest/services/311/RepresentativeDistricts/MapServer/0) is the common geography for historical reports and population. It has eight districts. The city adopted the redistricting plan in [April 2022, item 46](https://elpasotexas.legistar.com/View.ashx?M=M&ID=955880&GUID=8E4A3124-3979-424E-95B0-D74190CBF69F&G=2431E662-8524-4328-8249-389E26A066A2#page=26). The [pinned polygons](../city/public/context/districts.json) were retrieved on December 27, 2026. The same boundaries apply to every date in CityScope.

CityScope estimates 2020 residents in each district by assigning all residents of a Census block to the district containing its Census-defined internal point. A block is a small statistical geography. Its internal point is a reference location, and residents can live elsewhere within the block. Historical blocks can straddle newer boundaries. The estimates are computed for this map and may differ from counts based on voting precincts.

| District | Estimated 2020 residents |
| --- | ---: |
| 1 | 80,535 |
| 2 | 85,168 |
| 3 | 86,971 |
| 4 | 88,107 |
| 5 | 80,174 |
| 6 | 88,540 |
| 7 | 88,255 |
| 8 | 80,995 |
| All districts | 678,745 |

The calculation uses the [Census Bureau’s 2020 block layer](https://tigerweb.geo.census.gov/arcgis/rest/services/Census2020/Tracts_Blocks/MapServer/2). It checks all 9,995 populated blocks of El Paso County against the [county total](https://tigerweb.geo.census.gov/arcgis/rest/services/Census2020/State_County/MapServer/1/query?where=GEOID%3D%2748141%27&outFields=NAME%2CPOP100&returnGeometry=false&f=json) of 865,657 residents. Only internal points inside a single city council district contribute. The district sum is 70 residents below the [2020 city Census count](https://www.census.gov/quickfacts/fact/table/elpasocitytexas/PST040224) of 678,815. Differences in geography, dates and the use of one point per block can affect the reconciliation. No residual population is distributed across districts.

The city's [2022 plan packet, page 10](https://elpasotexas.legistar.com/View.ashx?M=F&ID=10839499&GUID=BCFC0670-EE5E-42C4-90A3-D85F94FEFC6B&G=2431E662-8524-4328-8249-389E26A066A2#page=10) has conflicting population and deviation columns. For example, it gives District 1 a population of 85,201 and an ideal population of 84,851.875 alongside a reported shortfall of 4,297. The EP311 map's population field is labelled POP2000. Computing the estimate from the 2020 blocks gives a reproducible baseline for the actual map.

## Interpreting the rates

- **Per 10,000** divides matching reports by estimated district residents and multiplies by 10,000. This metric follows the date, service, group and status filters. It covers the selected dates without annualization. Population changes since 2020 can alter comparisons. The cross-city view uses a different vintage, the 2025 citywide estimates.
- **Closed share** divides completed reports by all reports created during the selected dates for the chosen service or group. It deliberately includes all statuses in the denominator even if a status filter is active. Empty cohorts have no share. The data measures status at the latest refresh. El Paso’s feed lacks completion timestamps, so elapsed time cannot be recovered from these percentages.
- **Other 7** pools the other districts’ numerators and denominators before division. This gives each resident equal weight in a per-capita comparison and each report equal weight in a closure comparison. Unassigned reports stay in the citywide summary.
- **Equity** requires more evidence than differences in rates. Reporting access, local infrastructure, repeat reports, visitor traffic, service mix and the age of each cohort can all affect comparisons. Investigate comparable services, objective measures of need and operational records before attributing differences to service quality.

## Reproduction

Run `python scripts/district_population.py` to recompute population estimates from Census TIGERweb and compare them with [the saved figures](../city/districtPopulation.json). The script reads only block identifiers, internal point coordinates and population counts. No Census request runs in the application.

After a deliberate map revision, run `python scripts/district_population.py --write`, inspect the new denominators and update the source notes. Rebuild both report windows under the same map. Run `node --test tests/equity.test.mjs` to check the boundary fingerprint, pooled rates, filters, missing denominators and reconciliation.
