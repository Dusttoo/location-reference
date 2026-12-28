# Canada and United Kingdom source audit

This is the first bounded international slice. It contains no customer records, street addresses or postal rules. Other countries remain outside this candidate.

## Sources and rights

- [GeoNames extract documentation](https://download.geonames.org/export/dump/readme.txt): daily country files, administrative code reference, UTF-8 field definitions and CC BY 4.0 terms. The four exact import inputs are checksum-pinned in `sources/sources.json`; mutable URLs must not silently refresh a release. Their publication dates are the observed HTTP Last-Modified dates, not the vintage of every feature. Convenience aliases are not a language-aware or official-name registry. No postal-code files or network APIs are used.
- [Statistics Canada SGC 2021 introduction, Table B](https://www.statcan.gc.ca/en/subjects/standard/sgc/2021/introduction): canonical province/territory names and two-letter codes. GeoNames numeric admin codes are joined through the explicit repository crosswalk, not mistaken for Canadian official codes. The observed page bytes have SHA-256 `8952184626560cb04fb46f8b39a7ad083ed41a705e9ac0d7df89a63e1c9bb45f`; they are review evidence, not a parsed importer input.
- [ONS administrative geographies](https://www.ons.gov.uk/methodology/geography/ukgeographies/administrativegeography): identifies the four UK constituent countries. The page was read through the browser research service; a direct download returned 403. No exact page-input checksum is claimed. The computational region-name check uses the pinned GeoNames admin-code snapshot. UK grouping codes are `ENG`, `NIR`, `SCT`, `WLS`; no postal counties are inferred.

Subdivision notices:

Adapted from Statistics Canada, Standard Geographical Classification (SGC) 2021, Table B. This does not constitute an endorsement by Statistics Canada of this product. [Statistics Canada Open Licence](https://www.statcan.gc.ca/en/terms-conditions/open-licence).

Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). ONS is the subdivision reference, not an endorsement or source of the locality features.

## Selection and limits

The importer selects eight current populated-place feature codes, excluding abandoned/historical/destroyed/group features and unsupported kinds. Unknown subdivisions are counted and excluded. All 13 Canadian regions and all four UK constituents must produce nonempty shards. GeoNames' country file includes Northern Ireland; [OS Open Names](https://www.ordnancesurvey.co.uk/documents/product-support/user-guide/os-open-names-overview-v2.2.pdf) alone covers Great Britain, so it was not selected as a complete UK source.

Names retain Unicode normalization, scripts and accent variants. Homonyms keep separate IDs and points. Aliases have no inferred current, official or language status. Missing suggestions do not invalidate a locality; matched suggestions do not prove postal deliverability. Consumers retain unmatched locality/region input and decide explicit canonical matches using context. Source-provided feature points are approximate location references, not street or address coordinates.

The new layer reuses the existing record schema. Canadian canonical regions use two-letter abbreviations; UK regions use constituent codes. Source feature codes are retained in `designation`, and GeoNames IDs remain under `sourceMappings`. Repository IDs are deterministic on first import, then reconciled from the previous source mapping; disappeared records are deprecated, not deleted. Existing U.S. bytes and IDs and historical release manifests are unchanged. The catalog's snapshot date may be newer than an unchanged country manifest.

## Verification contract

The pinned snapshot yields 22,166 Canadian and 43,693 UK records, all active in this first import. Canadian exclusions: 295,275 non-populated features, 46 unsupported populated classes, one selected feature with an unmapped region. UK exclusions: 65,473 non-populated features, 32 unsupported populated classes, six selected features with unmapped regions. Northern Ireland contributes 687 records. These are source-selection counts, not coverage percentages or population totals.

The synthetic tests exercise accent/script variants, same-name places in distinct regions, Northern Ireland grouping, uncovered features/regions, malformed rows/points, source-key uniqueness and retained IDs/deprecations. They contain no source-export or private-member examples. Validation independently checks every output checksum, schema, record/key uniqueness, shard count/order, crosswalk coverage, country totals, lists and lifecycle metadata. Reimport equality and a Git comparison must demonstrate U.S. preservation before the candidate is handed off. This is reference data only: no application UI or participant satisfaction evidence applies.
