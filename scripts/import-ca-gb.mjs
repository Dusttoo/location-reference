import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareLocalities, convertRow, featureCodes, reconcile } from "./international.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const json = async (file) => JSON.parse(await readFile(path.join(root, file), "utf8"));
const save = async (file, value) => writeFile(path.join(root, file), `${JSON.stringify(value, null, 2)}\n`);
const checksum = async (file) => createHash("sha256").update(await readFile(path.join(root, file))).digest("hex");
const sources = await json("sources/sources.json");
const subdivisions = await json("sources/subdivisions-ca-gb.json");
const catalog = await json("catalog.json");
const previousRelease = await json(`releases/${catalog.release}.json`);
const outputs = new Set(previousRelease.outputs.map((item) => item.file));

/** Reject upstream changes before generating any output from mutable daily URLs. */
async function verifiedInput(source) {
  const file = `sources/downloads/${source.file}`;
  if (await checksum(file) !== source.sha256) throw new Error(`Source checksum mismatch: ${source.file}`);
  return path.join(root, file);
}

const adminSource = sources.sources.find((source) => source.id === "geonames-admin1-2026-12-28");
await verifiedInput(sources.sources.find((source) => source.id === "geonames-readme-2026-12-28"));
const adminText = await readFile(await verifiedInput(adminSource), "utf8");
const adminNames = new Map(adminText.trimEnd().split(/\r?\n/).map((line) => {
  const [key, name] = line.split("\t");
  return [key, name];
}));
const prepared = [];
for (const countryCode of ["CA", "GB"]) {
  const country = subdivisions.countries[countryCode];
  const source = sources.sources.find((item) => item.id === `geonames-${countryCode.toLowerCase()}-2026-12-28`);
  const input = await verifiedInput(source);
  for (const subdivision of country.subdivisions) {
    if (adminNames.get(`${countryCode}.${subdivision.sourceCode}`) !== subdivision.name) {
      throw new Error(`Subdivision source changed: ${countryCode}.${subdivision.sourceCode}`);
    }
  }
  const raw = execFileSync("unzip", ["-p", input, `${countryCode}.txt`], { encoding: "utf8", maxBuffer: 128 * 1024 * 1024 });
  const excludedByReason = {};
  const records = [];
  for (const line of raw.trimEnd().split(/\r?\n/)) {
    const result = convertRow(line, countryCode, country.subdivisions);
    if (result.excluded) excludedByReason[result.excluded] = (excludedByReason[result.excluded] ?? 0) + 1;
    else records.push(result.record);
  }
  const currentEntry = catalog.countries.find((entry) => entry.code === countryCode);
  const previous = [];
  if (currentEntry) {
    const manifest = await json(currentEntry.manifest);
    for (const shard of manifest.admin1) {
      const text = await readFile(path.join(root, shard.file), "utf8");
      previous.push(...text.trimEnd().split("\n").filter(Boolean).map(JSON.parse));
    }
  }
  prepared.push({ countryCode, country, source, excludedByReason, records: reconcile(records, previous, sources.release) });
}

for (const { countryCode, country, source, excludedByReason, records } of prepared) {
  const code = countryCode.toLowerCase();
  await mkdir(path.join(root, `data/${code}/admin1`), { recursive: true });
  const admin1 = [];
  for (const subdivision of country.subdivisions) {
    const shard = records.filter((record) => record.admin1.code === subdivision.code).sort(compareLocalities);
    if (!shard.length) throw new Error(`Empty subdivision: ${countryCode}-${subdivision.code}`);
    const file = `data/${code}/admin1/${subdivision.code}.jsonl`;
    await writeFile(path.join(root, file), `${shard.map((record) => JSON.stringify(record)).join("\n")}\n`);
    admin1.push({ code: subdivision.code, name: subdivision.name, count: shard.length, file });
    outputs.add(file);
  }
  admin1.sort((left, right) => left.code.localeCompare(right.code, "en"));
  const active = records.filter((record) => record.status === "active").sort(compareLocalities);
  const list = `lists/${code}-localities.txt`;
  await writeFile(path.join(root, list), `name\tregion\tkind\n${active.map((record) => [record.name, record.admin1.code, record.kind].join("\t")).join("\n")}\n`);
  const file = `data/${code}/manifest.json`;
  await save(file, {
    schemaVersion: 1, release: sources.release, countryCode,
    totals: { records: records.length, active: active.length, deprecated: records.length - active.length, merged: 0 },
    list, admin1,
    coverage: {
      level: "gazetteer-populated-place-suggestions", subdivisionLevel: country.subdivisionLevel,
      sourceId: source.id, includedFeatureCodes: featureCodes, excludedByReason,
      limitations: [
        "Not exhaustive, authoritative legal boundaries, address validation or postal deliverability.",
        "Includes named settlement sections and small populated localities. Unknown subdivisions and historical/abandoned/group features are excluded.",
        "Aliases are untyped GeoNames convenience names: language, official status and historic status are not inferred.",
        "Unmatched locality or region input remains valid consumer data; never infer a canonical match from a name alone.",
        ...(countryCode === "GB" ? ["Includes Northern Ireland. Constituents are grouping regions, not postal counties. Crown Dependencies and overseas territories are not GB coverage."] : [])
      ]
    }
  });
  catalog.countries = catalog.countries.filter((entry) => entry.code !== countryCode);
  catalog.countries.push({ code: countryCode, name: country.name, manifest: file, localityCount: records.length, activeLocalityCount: active.length });
  outputs.add(file);
  outputs.add(list);
}
catalog.release = sources.release;
catalog.updatedAt = sources.release;
await save("catalog.json", catalog);
outputs.add("sources/subdivisions-ca-gb.json");
const checksums = await Promise.all([...outputs].sort((left, right) => left.localeCompare(right, "en"))
  .map(async (file) => ({ file, sha256: await checksum(file) })));
await save(`releases/${sources.release}.json`, { schemaVersion: 1, release: sources.release, sources: sources.sources, outputs: checksums });
console.log(`Imported ${prepared.map(({ countryCode, records }) => `${countryCode}: ${records.length}`).join(", ")}; existing US files unchanged.`);
