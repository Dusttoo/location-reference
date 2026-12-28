import assert from "node:assert/strict";
import test from "node:test";
import { convertRow, localityId, normalizedNames, reconcile } from "../scripts/international.mjs";

const subdivisions = [{ sourceCode: "01", code: "AB", name: "Example Province" }, { sourceCode: "02", code: "BC", name: "Another Province" }];

/** Build only synthetic gazetteer rows; no customer or source address data belongs in fixtures. */
function row(overrides = {}) {
  const values = ["900000001", "Éxample", "Example", "E\u0301xample,Example,例示,EXAMPLE", "51", "-114", "P", "PPL", "CA", "", "01", "", "", "", "0", "", "0", "Etc/UTC", "2026-12-28"];
  for (const [index, value] of Object.entries(overrides)) values[Number(index)] = value;
  return values.join("\t");
}

test("Unicode variants survive without duplicating canonical or case-equivalent aliases", () => {
  const names = normalizedNames("Éxample", "Example", "E\u0301xample,Example,EXAMPLE,例示");
  assert.equal(names.name, "Éxample");
  assert.equal(names.aliases.length, 2);
  assert(names.aliases.includes("例示"));
  assert(names.aliases.some((value) => value.toLowerCase() === "example"));
});

test("homonyms retain distinct source and repository identities and region scopes", () => {
  const first = convertRow(row(), "CA", subdivisions).record;
  const second = convertRow(row({ 0: "900000002", 10: "02" }), "CA", subdivisions).record;
  assert.equal(first.name, second.name);
  assert.notEqual(first.id, second.id);
  assert.equal(first.admin1.code, "AB");
  assert.equal(second.admin1.code, "BC");
  assert.match(first.id, /^loc_[a-z2-7]{26}$/);
  assert.notEqual(first.id, first.sourceMappings.geonames.geonameId);
  assert.equal(first.id, localityId("900000001"));
  const sameRegion = convertRow(row({ 0: "900000003" }), "CA", subdivisions).record;
  assert.equal(first.admin1.code, sameRegion.admin1.code);
  assert.notEqual(first.id, sameRegion.id);
});

test("unknown regions and uncovered features are counted rather than guessed", () => {
  assert.deepEqual(convertRow(row({ 10: "00" }), "CA", subdivisions), { excluded: "unmappedSubdivision" });
  for (const code of ["PPLH", "PPLQ", "PPLW", "PPLCH", "PPLS"]) {
    assert.deepEqual(convertRow(row({ 7: code }), "CA", subdivisions), { excluded: "unsupportedPopulatedFeature" });
  }
  assert.deepEqual(convertRow(row({ 6: "S", 7: "PSTB" }), "CA", subdivisions), { excluded: "nonPopulatedFeature" });
});

test("UK constituent country crosswalk includes Northern Ireland without inventing postal counties", () => {
  const regions = [{ sourceCode: "NIR", code: "NIR", name: "Northern Ireland" }];
  const record = convertRow(row({ 8: "GB", 10: "NIR" }), "GB", regions).record;
  assert.equal(record.countryCode, "GB");
  assert.deepEqual(record.admin1, { code: "NIR", name: "Northern Ireland" });
  assert.equal(record.admin2, undefined);
});

test("malformed source rows, country mismatches and invalid coordinates fail closed", () => {
  assert.throws(() => convertRow("incomplete", "CA", subdivisions));
  assert.throws(() => convertRow(row({ 8: "GB" }), "CA", subdivisions));
  for (const [index, value] of [[4, ""], [4, "NaN"], [4, "91"], [5, "181"]]) {
    assert.throws(() => convertRow(row({ [index]: value }), "CA", subdivisions));
  }
});

test("updates preserve prior IDs and mark disappearing features deprecated exactly once", () => {
  const first = convertRow(row(), "CA", subdivisions).record;
  const prior = { ...first, id: "loc_aaaaaaaaaaaaaaaaaaaaaaaaaa" };
  const renamed = { ...first, name: "Synthetic New Name" };
  assert.equal(reconcile([renamed], [prior], "2026-12-28")[0].id, prior.id);
  const retired = reconcile([], [prior], "2026-12-28");
  assert.equal(retired[0].status, "deprecated");
  assert.equal(retired[0].deprecatedAt, "2026-12-28");
  assert.equal(reconcile([], retired, "2026-12-29")[0].deprecatedAt, "2026-12-28");
  assert.throws(() => reconcile([first, first], [], "2026-12-28"), /Duplicate/);
});
