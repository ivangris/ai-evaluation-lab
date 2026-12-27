# Real data exercise · Washington, DC 311

**Can a service category tell you whether an individual request needs immediate human review?** This exercise uses public service categories and administrative priorities from the District of Columbia Office of Unified Communications. It is separate from the scored Alder Bay experiment.

## Try the annotation exercise

1. Import [requests.csv](requests.csv) into the local lab. It contains 24 distinct DC service category names, with 16 assigned to development and eight held out. Each row represents a **category**. It contains no caller narrative or incident identifier.
2. Before inspecting the priority counts, apply the urgent and routine criteria from the [Alder Bay labeling guide](../../docs/LABELING.md). Use only the words in each row. Record a reason and note what extra information would change your decision. A missing fact cannot be assumed.
3. Save your own labeled copy, keeping the source file unchanged. Use `1` for urgent and `0` for routine. Resolve ambiguities and review the labels before scoring. If a decision cannot be defended, set that row aside before the run and record why. Keep both splits.
4. Interpret any results as agreement with **your category-level judgments**. These brief descriptions omit incident context. Your annotations belong to the exercise. This sample cannot establish performance on real incident narratives.

The service names were chosen by hand to contrast hazard terms, administrative requests, routine maintenance and ambiguous wording. Each category has equal weight in this exercise. A description such as a fire safety education request can also test whether the keyword rule overreacts. The `DC-001` through `DC-024` identifiers and `dev` and `test` assignments belong to the lab. The `urgent` and `rationale` cells start empty by design.

## Explore the aggregate data

Open [priorities.csv](priorities.csv) separately for analysis. Its three columns summarize all rows in the city's 2025 layer. **Do not import it as case-level labels.** The source documents a request priority field. It does not establish whether the specific record required immediate human review under the lab policy.

| CSV column | City field or calculation | Meaning |
| --- | --- | --- |
| `category` | `SERVICECODEDESCRIPTION` | Service type name |
| `priority` | `PRIORITY` | Recorded administrative priority, with null exported as an empty field |
| `count` | `COUNT(OBJECTID)` | Source rows in this category and priority combination |

**Try it first.** How many distinct categories have more than one recorded nonblank priority? How many source rows have priority Urgent or Emergency? Why would copying the most common priority into every case be misleading?

<details>
<summary>Show the SQLite query and interpretation</summary>

Start the SQLite command-line shell in this directory with a fresh database. The first two lines are shell commands. In another SQLite client, use its CSV import tool to create a table named `priorities` with the file's header row.

```sql
.mode csv
.import priorities.csv priorities

SELECT priority, SUM(CAST("count" AS INTEGER)) AS records
FROM priorities
GROUP BY priority
ORDER BY records DESC;

SELECT COUNT(*) AS categories_with_multiple_priorities
FROM (
    SELECT category
    FROM priorities
    WHERE NULLIF(priority, '') IS NOT NULL
    GROUP BY category
    HAVING COUNT(DISTINCT priority) > 1
);
```

The snapshot covers 440,600 source rows, 124 categories and 225 category–priority combinations. It includes 39 rows in the Test category and 23 in Sample SR, so the total is a count of layer records. It cannot be treated as a count of verified incidents.

| Recorded priority | Rows |
| --- | ---: |
| Standard | 439,847 |
| Urgent | 310 |
| High | 291 |
| Emergency | 108 |
| Medium | 24 |
| Missing | 20 |

There are 52 categories with multiple nonblank priorities. Urgent and Emergency together account for 418 of 440,600 records, about 0.095%. This measures the frequency of two administrative codes. It cannot estimate the lab's positive rate.

For example, Traffic Signal Issue alone appears under five priorities. Of 9,027 records, 8,991 are Standard, 16 Urgent, 16 High, three Emergency and one Medium. A category-wide majority rule erases this variation. Even a perfect reconstruction of the priorities would leave the separate question of immediate human review unresolved.

</details>

## Verify and reproduce

From the repository root, use `python examples/municipal/check.py` to check both files locally. The optional `python examples/municipal/check.py --live` contacts the public DC ArcGIS service and compares every grouped count and an independent total. It transmits no local records and changes no files. A later revision of the city layer may produce a difference.

The snapshot was retrieved on December 27, 2026. The [source query in check.py](check.py) uses the full 2025 layer with no geographic or status filters. It groups by the two category and priority fields on the server, counts internal row IDs and requests no geometry. The lab sorts the groups, renames columns and selects 24 unaltered service names for the exercise. No street addresses, personal names, individual request IDs or free-text notes appear in these files.

## Attribution and reuse

Source © District of Columbia Office of Unified Communications, [311 City Service Requests in 2025](https://opendata.dc.gov/datasets/85a2474b468b4dfeb84f9165210fe5a3_18). See the [Data.gov catalog and license](https://catalog.data.gov/dataset/311-city-service-requests-in-2025), [city layer](https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/ServiceRequests/FeatureServer/18) and [field definitions](https://www.arcgis.com/sharing/rest/content/items/85a2474b468b4dfeb84f9165210fe5a3/info/metadata/metadata.xml?format=default&output=html).

These two CSV adaptations carry the source's [Creative Commons Attribution 4.0 International license](https://creativecommons.org/licenses/by/4.0/). Keep the credit, source, license and a description of any further changes with redistributed copies. The repository's MIT license applies separately to the lab code. No district endorsement is implied.
