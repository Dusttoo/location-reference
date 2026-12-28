import { readFile } from "node:fs/promises";
import path from "node:path";
import { compareLocalities, featureCodes } from "./international.mjs";

/** Validate the bounded international layer without changing or weakening the existing US checks. */
export async function validateInternational({ root, catalog, sources, outputFiles, ids, ajv, assert }) {
  const load = async (file) => JSON.parse(await readFile(path.join(root, file), "utf8"));
  const crosswalk = await load("sources/subdivisions-ca-gb.json");
  assert(outputFiles.has("sources/subdivisions-ca-gb.json"), "Subdivision crosswalk missing from release");
  const sourceKeys = new Set();
  const validate = ajv.getSchema("https://location-reference.local/schema/locality.schema.json");
  const validateManifest = ajv.getSchema("https://location-reference.local/schema/country-manifest.schema.json");
  for (const countryCode of ["CA", "GB"]) {
    const entry = catalog.countries.find((item) => item.code === countryCode);
    assert(Boolean(entry), `Missing ${countryCode} catalog entry`);
    assert(entry.manifest === `data/${countryCode.toLowerCase()}/manifest.json`, "Invalid international manifest path");
    const country = await load(entry.manifest);
    assert(validateManifest(country), `${entry.manifest}: ${ajv.errorsText(validateManifest.errors)}`);
    assert(country.countryCode === countryCode && country.release === catalog.release, "International release mismatch");
    const subdivisions = crosswalk.countries[countryCode].subdivisions;
    assert(subdivisions.length === (countryCode === "CA" ? 13 : 4), "Incomplete subdivision crosswalk");
    assert(new Set(subdivisions.map((item) => item.code)).size === subdivisions.length, "Duplicate canonical subdivision");
    assert(new Set(subdivisions.map((item) => item.sourceCode)).size === subdivisions.length, "Duplicate source subdivision");
    assert(country.admin1.length === subdivisions.length, "Missing subdivision shard");
    const coverage = country.coverage;
    assert(Boolean(coverage) && JSON.stringify(coverage.includedFeatureCodes) === JSON.stringify(featureCodes), "Feature coverage mismatch");
    const source = sources.sources.find((item) => item.id === coverage.sourceId);
    assert(source?.file === `${countryCode}.zip` && source.license === "CC-BY-4.0" && Boolean(source.attribution), "Missing country provenance/attribution");
    const all = [];
    const regions = new Set();
    for (const shard of country.admin1) {
      const subdivision = subdivisions.find((item) => item.code === shard.code);
      assert(Boolean(subdivision) && !regions.has(shard.code), "Unknown or duplicate subdivision");
      regions.add(shard.code);
      assert(shard.name === subdivision.name && shard.file === `data/${countryCode.toLowerCase()}/admin1/${shard.code}.jsonl`, "Shard identity mismatch");
      assert(outputFiles.has(shard.file), `Shard missing from release: ${shard.file}`);
      const text = await readFile(path.join(root, shard.file), "utf8");
      assert(text.endsWith("\n"), "Missing shard final newline");
      const records = text.trimEnd().split("\n").map((line) => JSON.parse(line));
      assert(records.length === shard.count, "Shard total mismatch");
      let previous;
      for (const record of records) {
        assert(validate(record), `${shard.file}: ${ajv.errorsText(validate.errors)}`);
        assert(record.countryCode === countryCode && record.admin1.code === shard.code && record.admin1.name === shard.name, "Record geography mismatch");
        assert(record.kind === "populated-place" && featureCodes.includes(record.designation) && record.searchTier === 3 && record.coordinates.source === "geonames", "Record classification mismatch");
        const key = record.sourceMappings.geonames?.geonameId;
        assert(Boolean(key) && !sourceKeys.has(key) && !ids.has(record.id), "Duplicate source key or stable ID");
        sourceKeys.add(key);
        ids.add(record.id);
        assert(!previous || compareLocalities(previous, record) <= 0, "Unsorted shard");
        previous = record;
        assert(record.status === "active" ? !record.deprecatedAt && !record.mergedInto : record.status === "deprecated" && Boolean(record.deprecatedAt) && !record.mergedInto, "Invalid lifecycle metadata");
        const aliases = record.aliases ?? [];
        assert(new Set(aliases.map((alias) => alias.toLowerCase())).size === aliases.length, "Duplicate aliases");
        assert(!aliases.some((alias) => alias.toLowerCase() === record.name.toLowerCase()), "Canonical name repeated as alias");
        assert([record.name, ...aliases].every((value) => value === value.normalize("NFC") && !/[\t\r\n]/u.test(value)), "Invalid normalized name");
        assert(aliases.every((alias, index) => !index || aliases[index - 1].localeCompare(alias, "en") <= 0), "Unsorted aliases");
        all.push(record);
      }
    }
    const active = all.filter((record) => record.status === "active").sort(compareLocalities);
    assert(all.length === country.totals.records && active.length === country.totals.active && all.length - active.length === country.totals.deprecated && country.totals.merged === 0, "Country totals mismatch");
    assert(entry.localityCount === all.length && entry.activeLocalityCount === active.length, "Catalog totals mismatch");
    assert(outputFiles.has(entry.manifest) && outputFiles.has(country.list), "International core outputs missing");
    assert(country.list === `lists/${countryCode.toLowerCase()}-localities.txt`, "Invalid list path");
    const expected = `name\tregion\tkind\n${active.map((record) => [record.name, record.admin1.code, record.kind].join("\t")).join("\n")}\n`;
    assert(await readFile(path.join(root, country.list), "utf8") === expected, "International list mismatch");
  }
  console.log(`Validated ${sourceKeys.size} CA/GB locality records across 17 subdivisions.`);
}
