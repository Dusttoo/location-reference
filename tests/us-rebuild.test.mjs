import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");

/** Build only synthetic source archives and a multi-country published snapshot. */
async function fixture(directory) {
  const put = async (file, bytes) => {
    await mkdir(path.dirname(path.join(directory, file)), { recursive: true });
    await writeFile(path.join(directory, file), bytes);
  };
  const json = async (file, value) => put(file, `${JSON.stringify(value, null, 2)}\n`);
  for (const script of ["import-us.mjs", "import-us-zctas.mjs", "rebuild-snapshot.mjs"]) {
    await mkdir(path.join(directory, "scripts"), { recursive: true });
    await cp(path.join(root, "scripts", script), path.join(directory, "scripts", script));
  }
  const zip = async (file, member, contents) => {
    const staging = await mkdtemp(path.join(directory, "zip-"));
    try {
      await mkdir(path.dirname(path.join(staging, member)), { recursive: true });
      await writeFile(path.join(staging, member), contents);
      await mkdir(path.join(directory, "sources/downloads"), { recursive: true });
      execFileSync("zip", ["-q", path.join(directory, "sources/downloads", file), member], { cwd: staging });
    } finally {
      await rm(staging, { recursive: true });
    }
  };
  await zip("2026_Gaz_place_national.zip", "places.txt", "USPS|GEOID|ANSICODE|NAME|LSAD|FUNCSTAT|INTPTLAT|INTPTLONG\nTX|4800001|00000001|Synthetic Settlement city|25|A|30|-90\n");
  await zip("FedCodes_National_Text.zip", "Text/federal.txt", "feature_id|feature_class|census_code|census_class_code\n7001|Populated Place|00001|C1\n");
  const unmatched = "7002|Synthetic Hamlet|48|Example State|31|-91|Example County|001\n";
  await zip("PopulatedPlaces_National_Text.zip", "Text/places.txt", "feature_id|feature_name|state_numeric|state_name|prim_lat_dec|prim_long_dec|county_name|county_numeric\n"
    + "7001|Synthetic Settlement|48|Example State|30|-90|Example County|001\n" + unmatched + unmatched
    + "7003|Synthetic Unknown|||0|0||\n7004|Synthetic Hamlet (historical)|48|Example State|32|-92|Example County|001\n");
  await zip("AllNames_National_Text.zip", "Text/names.txt", "feature_id|feature_name|feature_name_official\n7002|Synthetic Variant|Variant\n");
  const codes = Array.from({ length: 30000 }, (_, index) => String(index).padStart(5, "0"));
  await zip("zctas.zip", "zctas.txt", "GEOID|GEOIDFQ|ALAND|AWATER|ALAND_SQMI|AWATER_SQMI|INTPTLAT|INTPTLONG\n"
    + codes.map((code) => `${code}||||||0|0`).join("\n") + "\n");
  const sources = [
    { id: "census-zcta-2026", file: "zctas.zip", sha256: hash(await readFile(path.join(directory, "sources/downloads/zctas.zip"))) },
    { id: "synthetic-ca-source", sha256: "a".repeat(64) }, { id: "synthetic-gb-source", sha256: "b".repeat(64) },
    { id: "geonames-admin1-2026-12-28", sha256: "d".repeat(64) },
    { id: "geonames-readme-2026-12-28", sha256: "e".repeat(64) },
    { id: "census-places-2026", sha256: "f".repeat(64) },
    ...["gnis-populated-places-2026-09", "gnis-federal-codes-2026-09", "gnis-all-names-2026-09"].map((id) => ({ id, sha256: "1".repeat(64) }))
  ];
  await json("sources/sources.json", { release: "2026-02-01", sources });
  await put("data/us/zctas.jsonl", codes.map((code) => JSON.stringify({ id: `us:zcta:${code}`, code,
    coordinates: { latitude: 0, longitude: 0, kind: "census-representative-point" }, sourceId: "census-zcta-2026" })).join("\n") + "\n");
  await put("lists/us-zctas.txt", "zcta\tlatitude\tlongitude\n" + codes.map((code) => `${code}\t0\t0`).join("\n") + "\n");
  await put("lists/us-localities.txt", "name\tstate\tcounty\tkind\n");
  await mkdir(path.join(directory, "data/us/admin1"), { recursive: true });
  await json("data/us/manifest.json", { schemaVersion: 1, release: "2026-01-01", countryCode: "US",
    totals: { records: 0, active: 0, deprecated: 0, merged: 0 }, list: "lists/us-localities.txt", admin1: [],
    zcta: { file: "data/us/zctas.jsonl", list: "lists/us-zctas.txt", count: 30000, sourceId: "census-zcta-2026", boundaryVintage: "2020" } });
  const foreignFiles = [];
  for (const code of ["CA", "GB"]) {
    const prefix = code.toLowerCase();
    const files = [`data/${prefix}/manifest.json`, `data/${prefix}/admin1/EX.jsonl`, `lists/${prefix}-localities.txt`];
    await put(files[1], `${JSON.stringify({ name: "Synthetic Locality", countryCode: code })}\n`);
    await put(files[2], "name\tregion\tkind\nSynthetic Locality\tEX\tpopulated-place\n");
    await json(files[0], { schemaVersion: 1, release: "2026-01-01", countryCode: code,
      totals: { records: 1, active: 1, deprecated: 0, merged: 0 }, list: files[2],
      admin1: [{ code: "EX", name: "Synthetic Region", count: 1, file: files[1] }],
      coverage: { sourceId: `synthetic-${prefix}-source`, excludedByReason: { unmappedSubdivision: 7 } } });
    foreignFiles.push(...files);
  }
  await json("sources/subdivisions-ca-gb.json", { synthetic: true });
  foreignFiles.push("sources/subdivisions-ca-gb.json");
  await json("catalog.json", { schemaVersion: 1, release: "2026-01-01", updatedAt: "2026-01-01", countries: [
    { code: "US", name: "United States", manifest: "data/us/manifest.json", localityCount: 0, activeLocalityCount: 0, zctaCount: 30000 },
    ...["CA", "GB"].map((code) => ({ code, name: `Synthetic ${code}`, manifest: `data/${code.toLowerCase()}/manifest.json`, localityCount: 1, activeLocalityCount: 1 }))
  ] });
  const outputs = [...foreignFiles, "data/us/manifest.json", "lists/us-localities.txt", "data/us/zctas.jsonl", "lists/us-zctas.txt", "catalog.json"];
  await json("releases/2026-01-01.json", { schemaVersion: 1, release: "2026-01-01", sources,
    outputs: await Promise.all(outputs.map(async (file) => ({ file, sha256: hash(await readFile(path.join(directory, file))) }))) });
  return { foreignFiles, sources };
}

/** Verify actual release checksums while capturing the bytes needed to prove rebuild stability. */
async function snapshot(directory) {
  const catalog = JSON.parse(await readFile(path.join(directory, "catalog.json"), "utf8"));
  const releasePath = `releases/${catalog.release}.json`;
  const release = JSON.parse(await readFile(path.join(directory, releasePath), "utf8"));
  const files = {};
  for (const output of release.outputs) {
    files[output.file] = hash(await readFile(path.join(directory, output.file)));
    assert.equal(files[output.file], output.sha256);
  }
  files[releasePath] = hash(await readFile(path.join(directory, releasePath)));
  return { catalog, release, files };
}

test("both real US commands preserve foreign layers, ZCTAs, IDs and source statistics", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "location-reference-rebuild-"));
  try {
    const { foreignFiles, sources } = await fixture(directory);
    const before = await snapshot(directory);
    const run = (script) => execFileSync(process.execPath, ["--max-old-space-size=128", `scripts/${script}.mjs`], {
      cwd: directory, timeout: 10000, stdio: ["ignore", "pipe", "pipe"]
    });
    run("import-us");
    const rebuilt = await snapshot(directory);
    assert.deepEqual(rebuilt.catalog.countries.map((country) => country.code), ["US", "CA", "GB"]);
    assert.deepEqual(rebuilt.release.sources, sources);
    for (const file of [...foreignFiles, "data/us/zctas.jsonl", "lists/us-zctas.txt"]) assert.equal(rebuilt.files[file], before.files[file], file);
    const country = JSON.parse(await readFile(path.join(directory, "data/us/manifest.json"), "utf8"));
    assert.deepEqual(country.totals, { records: 3, active: 2, deprecated: 1, merged: 0, censusPlaces: 1,
      unmatchedGnisPopulatedPlaces: 2, historicalGnisPopulatedPlaces: 1, excludedGnisWithoutGeography: 1, excludedDuplicateGnisRows: 1 });
    assert.equal(country.zcta.count, 30000);
    assert.equal(rebuilt.catalog.countries[0].zctaCount, 30000);
    run("import-us-zctas");
    assert.deepEqual(await snapshot(directory), rebuilt);
    run("import-us");
    assert.deepEqual(await snapshot(directory), rebuilt);
    const withoutZcta = JSON.parse(await readFile(path.join(directory, "data/us/manifest.json"), "utf8"));
    delete withoutZcta.zcta;
    const catalogWithoutZcta = structuredClone(rebuilt.catalog);
    delete catalogWithoutZcta.countries[0].zctaCount;
    await writeFile(path.join(directory, "data/us/manifest.json"), `${JSON.stringify(withoutZcta, null, 2)}\n`);
    await writeFile(path.join(directory, "catalog.json"), `${JSON.stringify(catalogWithoutZcta, null, 2)}\n`);
    const releaseWithoutZcta = structuredClone(rebuilt.release);
    releaseWithoutZcta.outputs = releaseWithoutZcta.outputs.filter((output) => !["data/us/zctas.jsonl", "lists/us-zctas.txt"].includes(output.file));
    for (const output of releaseWithoutZcta.outputs) output.sha256 = hash(await readFile(path.join(directory, output.file)));
    await writeFile(path.join(directory, "releases/2026-02-01.json"), `${JSON.stringify(releaseWithoutZcta, null, 2)}\n`);
    run("import-us-zctas");
    assert.deepEqual(await snapshot(directory), rebuilt);
    const catalogBytes = await readFile(path.join(directory, "catalog.json"));
    const usBytes = await readFile(path.join(directory, "data/us/manifest.json"));
    const sourcePath = path.join(directory, "sources/sources.json");
    const sourceBytes = await readFile(sourcePath);
    const changedSources = JSON.parse(sourceBytes);
    changedSources.sources[1].sha256 = "c".repeat(64);
    await writeFile(sourcePath, JSON.stringify(changedSources));
    for (const script of ["import-us", "import-us-zctas"]) {
      assert.throws(() => run(script), /Preserved layer source changed/);
      assert.deepEqual(await snapshot(directory), rebuilt);
    }
    await writeFile(sourcePath, sourceBytes);
    for (const id of ["geonames-admin1-2026-12-28", "geonames-readme-2026-12-28", "census-places-2026",
      "gnis-populated-places-2026-09", "gnis-federal-codes-2026-09", "gnis-all-names-2026-09"]) {
      const drifted = JSON.parse(sourceBytes);
      drifted.sources.find((source) => source.id === id).sha256 = "0".repeat(64);
      await writeFile(sourcePath, JSON.stringify(drifted));
      for (const script of !id.startsWith("geonames-") ? ["import-us-zctas"] : ["import-us", "import-us-zctas"]) {
        assert.throws(() => run(script), /Preserved layer source changed/);
        assert.deepEqual(await snapshot(directory), rebuilt);
      }
    }
    await writeFile(sourcePath, sourceBytes);
    await writeFile(path.join(directory, foreignFiles[1]), "corrupted\n");
    for (const script of ["import-us", "import-us-zctas"]) {
      assert.throws(() => run(script), /Snapshot checksum mismatch/);
      assert.deepEqual(await readFile(path.join(directory, "catalog.json")), catalogBytes);
      assert.deepEqual(await readFile(path.join(directory, "data/us/manifest.json")), usBytes);
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
