# Location Reference

A versioned, source-audited catalog of canonical localities. The first release covers the United States, the District of Columbia, Puerto Rico, and U.S. territories by reconciling official U.S. Census Bureau and USGS GNIS data.

The repository is designed as shared reference data, not as an autocomplete service. Consumers can vendor a pinned release, load the JSONL shards they need, or copy the static text lists.

## Current release

Candidate release `2026-12-28` preserves the U.S. snapshot from `2026-11-15`:

- 186,877 canonical records
- 176,176 active localities
- 32,363 Census places
- 154,514 additional GNIS populated-place records
- 101,639 aliases across 61,604 records
- 10,701 source-designated historical records retained as deprecated
- 33,791 Census ZIP Code Tabulation Areas (ZCTAs), separate from localities

In product language, a “city” can therefore include incorporated cities, towns, villages and equivalent legal entities; Census-designated places; and recognized unincorporated communities. The `kind` field preserves the distinction.

## Files

| Path | Purpose |
| --- | --- |
| [`catalog.json`](catalog.json) | Entry point and release metadata |
| [`data/us/manifest.json`](data/us/manifest.json) | U.S. totals and state/territory shard index |
| `data/us/admin1/*.jsonl` | One canonical locality per line, sharded by postal abbreviation |
| [`data/us/zctas.jsonl`](data/us/zctas.jsonl) | Five-digit Census ZCTA codes and representative points |
| [`lists/us-localities.txt`](lists/us-localities.txt) | Copy-friendly tab-separated active list: name, state, county, kind |
| [`lists/us-zctas.txt`](lists/us-zctas.txt) | Copy-friendly tab-separated ZCTA code and representative coordinates |
| [`sources/sources.json`](sources/sources.json) | Exact source URLs, dates, licenses and SHA-256 checksums |
| `data/{ca,gb}/manifest.json` | International coverage, exclusions and subdivision shard index |
| `data/{ca,gb}/admin1/*.jsonl` | Populated-place suggestions grouped by canonical subdivision |
| `lists/{ca,gb}-localities.txt` | Active suggestion names, regions and kinds |
| [`sources/subdivisions-ca-gb.json`](sources/subdivisions-ca-gb.json) | Explicit source-to-canonical subdivision crosswalk |
| `releases/*.json` | Immutable release input/output checksums |
| `schema/*.schema.json` | JSON Schema contracts |

JSONL keeps large files streamable and makes state-level imports inexpensive. Every canonical record has a repository-owned `loc_…` identifier. Source identifiers live under `sourceMappings`, so future reconciliation does not change customer references or URLs.

## Record model

```json
{
  "id": "loc_…",
  "name": "Example",
  "slug": "example",
  "aliases": ["Example City"],
  "countryCode": "US",
  "admin1": { "code": "TX", "name": "Texas", "fips": "48" },
  "admin2": { "name": "Example", "fips": "001" },
  "kind": "incorporated-place",
  "status": "active",
  "searchTier": 1,
  "coordinates": { "latitude": 0, "longitude": 0, "source": "census" },
  "sourceMappings": {
    "census": { "geoid": "…", "ansiCode": "…", "lsad": "…", "functionalStatus": "…" },
    "gnis": [{ "featureId": "…" }]
  }
}
```

`searchTier` is a ranking hint, not a completeness filter:

1. Census incorporated and equivalent legal places
2. Census-designated places and equivalents
3. GNIS populated places not reconciled to a Census place

## ZIP area search layer

`data/us/manifest.json` points to the separate ZCTA JSONL file and its source.
A record looks like this:

```json
{"id":"us:zcta:00601","code":"00601","coordinates":{"latitude":18.180621,"longitude":-66.749931,"kind":"census-representative-point"},"sourceId":"census-zcta-2026"}
```

Treat `code` as a five-character string so leading zeroes survive. The points
are Census representative points for geographic areas delineated from 2020
blocks; they are not address coordinates or USPS ZIP delivery boundaries.
The 2026 Census file covers the 50 states, DC, and Puerto Rico, but omits the
other U.S. territories that have locality records here. Not every valid USPS
ZIP has a ZCTA. See the [Census ZCTA guidance](https://www.census.gov/programs-surveys/geography/guidance/geo-areas/zctas.html)
and [2026 Gazetteer notes](https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.2026.html).

For marketplace search, use a ZIP code only to select a ZCTA representative
point. Measure an approximate distance from that point to a breeder's chosen
locality point, keeping the breeder's public location and stored reference as
the locality. Label distances as approximate and include results near the
radius edge if the app cannot determine which side they fall on. If a five-digit
code is absent, offer city search; absence does not prove that the USPS ZIP is
invalid. This layer does not provide a preferred postal city or an exact
ZIP-to-locality relationship. A nearby city label requires a separately sourced
geographic relationship and should not be inferred from the nearest point.

County data comes from the GNIS feature point. It identifies that point’s county; it is not a complete list of every county intersected by a multi-county legal place.

## Source and reconciliation policy

1. Import the national Census Places Gazetteer as the canonical legal/statistical place layer.
2. Join GNIS Federal Codes to Census GEOIDs when an exact state and Census place code match exists.
3. Add geographically usable, unmatched GNIS populated places as canonical localities.
4. Attach GNIS variant names as aliases.
5. Keep source mappings separate from repository-owned stable IDs.
6. Retain retired records as `deprecated` or `merged`; never silently recycle an ID.
7. Pin source and generated-file checksums for every release.

The initial GNIS source includes 5,603 rows without a usable state or coordinate pair. They are counted in the manifest but cannot safely become canonical locality records. One duplicated current/vacated GNIS row is also counted and deduplicated by feature ID. See [`docs/research/2026-10-13-us-source-audit.md`](docs/research/2026-10-13-us-source-audit.md) for the complete audit.

## Rebuild and validate

Node.js 22 or newer and the system `unzip` and `zip` commands are required (`zip` builds synthetic test archives only).

```sh
npm ci
npm run download:zctas
npm run import:us-zctas
npm test
git diff --exit-code
```

Downloads are intentionally ignored by Git. `npm run download:zctas` fetches and checksum-verifies the pinned Census file. Validation checks schemas, stable-ID uniqueness, source-key uniqueness, shard sorting and counts, both static lists, ZCTA code uniqueness and point bounds, and every current-release output checksum. The 2026-10-13 manifest describes the initial locality-only release; use its corresponding Git revision to retrieve those output files. A full locality rebuild additionally needs the original pinned GNIS downloads because the upstream GNIS URLs can change in place; `npm run download` will reject changed bytes.

## International expansion

Only the four explicitly rebuilt US locality source entries may change in `import:us`; only the Census ZCTA entry may change in `import:us-zctas`. Every other input entry, including shared GeoNames administrative and licence-document inputs, must exactly match the prior release; additions, removals and duplicate IDs fail before writes. Both US rebuild commands verify the current snapshot's output checksums before writing. A full locality rebuild preserves other country entries/manifests, their source provenance and shared outputs, as well as the separate ZCTA layer. A ZCTA rebuild preserves the locality layers. Unchanged country snapshots retain their original date. If a preserved country's source pin has changed, rebuild that country first; neither US command silently relabels old foreign output with new provenance. Synthetic command-level tests exercise both rebuilds, exclusion statistics, repeated stable outputs and rejection of a corrupted preserved shard before any output write.

The Canada and United Kingdom layer uses checksum-pinned GeoNames country snapshots: 22,166 Canadian and 43,693 UK locality suggestions. Canada has 13 province/territory shards; the United Kingdom has England, Northern Ireland (687 suggestions), Scotland and Wales. These are grouping regions, not postal counties. Crown Dependencies and overseas territories are outside GB coverage.

The import selects `PPL`, `PPLA`, `PPLA2`, `PPLA3`, `PPLA4`, `PPLC`, `PPLL` and `PPLX`. It includes settlement sections as well as smaller localities. Historical, abandoned, destroyed, grouped and other feature classes are excluded; missing or unmapped regions are counted rather than guessed. Country manifests declare exact counts and exclusions. Coverage is a gazetteer suggestion layer, not an exhaustive legal, municipal or postal register. GeoNames is community-maintained, not an official address authority.

Canonical region codes in locality records are `AB` through `YT` for Canada and `ENG`, `NIR`, `SCT`, `WLS` for the UK. The crosswalk keeps GeoNames' Canadian numeric source codes separate. `designation` retains the source feature code and `sourceMappings.geonames.geonameId` retains the source key. Repository-owned `loc_` IDs use a distinct namespace and remain stable across name changes. Removed source records are retained as deprecated on later imports.

Names and convenience aliases preserve accents and scripts. These aliases have no inferred language, preferred-name or historical labels. Homonyms remain separate records, including within a region; consumers must not choose a canonical record by name alone. An unmatched locality or region is not invalid and must remain available for manual entry. A catalog match does not verify an address or deliverability. There is no international postcode dataset in this slice.

To rebuild this layer, obtain the exact pinned snapshots (daily upstream URLs can change), then run:

```sh
npm run download
npm run import:ca-gb
npm test
git diff --exit-code
```

The importer rejects changed source bytes. `npm run download` also includes the existing US sources; it is not necessary to reimport US data when rebuilding CA/GB. Use `node scripts/download-sources.mjs --source <id>` for each of the four `geonames-` entries when only rebuilding CA/GB. The current release may reference an older unchanged country snapshot: the U.S. manifest, shards, lists and IDs are preserved byte-for-byte. Historical release manifests remain immutable.

The public OpenStreetMap Nominatim service is not a canonical source or an autocomplete backend for this project.

## Licensing

The U.S. government source data identified in [`sources/sources.json`](sources/sources.json) is public domain. Original scripts, schemas and documentation in this repository are released under the [MIT License](LICENSE). Source organizations do not endorse this project, and consumers should preserve source provenance when redistributing the data.

Canada/UK locality data contains [GeoNames](https://www.geonames.org/) data, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Location Reference filters features, normalizes names, groups regions and assigns repository IDs; preserve that attribution and change notice when redistributing these records. The MIT license does not replace third-party data licenses. See the [source audit](docs/research/2026-12-28-ca-gb-source-audit.md) for official subdivision references and their notices.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Changes to generated data must update the source manifest, regenerate the release, include a reviewed diff and pass all validation checks.
