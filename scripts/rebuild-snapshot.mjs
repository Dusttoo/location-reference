import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";

/** Validate the published snapshot before a partial rebuild can write or replace shared indexes. */
export async function readSnapshot(root, sources, rebuiltSourceIds) {
  const json = async (file) => JSON.parse(await readFile(path.join(root, file), "utf8"));
  const catalog = await json("catalog.json");
  const release = await json(`releases/${catalog.release}.json`);
  if (catalog.schemaVersion !== 1 || release.schemaVersion !== 1 || release.release !== catalog.release) {
    throw new Error("Snapshot release mismatch or unsupported version");
  }
  const priorSources = new Map(release.sources.map((source) => [source.id, source]));
  const nextSources = new Map(sources.sources.map((source) => [source.id, source]));
  if (priorSources.size !== release.sources.length || nextSources.size !== sources.sources.length) {
    throw new Error("Duplicate snapshot source ID");
  }
  for (const id of new Set([...priorSources.keys(), ...nextSources.keys()])) {
    if (!rebuiltSourceIds.includes(id) && JSON.stringify(priorSources.get(id)) !== JSON.stringify(nextSources.get(id))) {
      throw new Error(`Preserved layer source changed: ${id}`);
    }
  }
  const files = new Set();
  for (const output of release.outputs) {
    const resolved = path.resolve(root, output.file);
    if (!resolved.startsWith(`${root}${path.sep}`) || files.has(output.file)) throw new Error("Invalid snapshot output path");
    files.add(output.file);
    const actual = createHash("sha256").update(await readFile(resolved)).digest("hex");
    if (actual !== output.sha256) throw new Error(`Snapshot checksum mismatch: ${output.file}`);
  }
  if (!files.has("catalog.json")) throw new Error("Snapshot omits catalog");
  const countries = new Map();
  for (const entry of catalog.countries) {
    if (!/^[A-Z]{2}$/.test(entry.code) || countries.has(entry.code)
      || entry.manifest !== `data/${entry.code.toLowerCase()}/manifest.json` || !files.has(entry.manifest)) {
      throw new Error("Invalid snapshot country index");
    }
    const country = await json(entry.manifest);
    if (country.schemaVersion !== 1 || country.release > catalog.release
      || country.countryCode !== entry.code || country.totals.records !== entry.localityCount
      || country.totals.active !== entry.activeLocalityCount
      || country.admin1.reduce((count, shard) => count + shard.count, 0) !== country.totals.records
      || !files.has(country.list) || country.admin1.some((shard) => !files.has(shard.file))
      || (country.zcta && (!files.has(country.zcta.file) || !files.has(country.zcta.list) || country.zcta.count !== entry.zctaCount))) {
      throw new Error(`Invalid snapshot country manifest: ${entry.code}`);
    }
    if (entry.code !== "US") {
      const sourceId = country.coverage?.sourceId;
      const priorSource = release.sources.find((item) => item.id === sourceId);
      const currentSource = sources.sources.find((item) => item.id === sourceId);
      if (!priorSource || JSON.stringify(priorSource) !== JSON.stringify(currentSource)) {
        throw new Error(`Preserved country source changed: ${entry.code}`);
      }
    }
    countries.set(entry.code, country);
  }
  if (!countries.has("US")) throw new Error("Snapshot omits US country");
  return { catalog, release, countries };
}

/** Retain every prior output except the US locality layer and its shared catalog entry. */
export function preservedLocalityOutputs(snapshot) {
  return snapshot.release.outputs.filter((output) => ![
    "catalog.json", "data/us/manifest.json", "lists/us-localities.txt"
  ].includes(output.file) && !/^data\/us\/admin1\/[^/]+\.jsonl$/.test(output.file));
}

/** Preserve a country's snapshot date when the rebuilt manifest is otherwise exactly unchanged. */
export function preserveCountryRelease(next, previous, dataUnchanged) {
  const comparable = (country) => Object.fromEntries(Object.entries(country).filter(([key]) => key !== "release"));
  if (dataUnchanged && JSON.stringify(comparable(next)) === JSON.stringify(comparable(previous))) next.release = previous.release;
  return next;
}
