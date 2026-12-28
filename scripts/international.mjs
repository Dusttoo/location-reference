import { createHash } from "node:crypto";

export const featureCodes = ["PPL", "PPLA", "PPLA2", "PPLA3", "PPLA4", "PPLC", "PPLL", "PPLX"];

/** Return a repository-owned deterministic ID, distinct from the source key. */
export function localityId(geonameId) {
  const bytes = createHash("sha256").update(`location-reference/v1/geonames:${geonameId}`).digest();
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  let bits = 0;
  let value = 0;
  let result = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      result += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  return `loc_${result.slice(0, 26)}`;
}

/** Preserve Unicode names and distinct accent/script variants; aliases are untyped source suggestions. */
export function normalizedNames(name, asciiName, alternateNames) {
  const canonical = name.normalize("NFC").trim();
  if (!canonical || /[\t\r\n]/u.test(canonical)) throw new Error("Invalid locality name");
  const variants = [asciiName, ...alternateNames.split(",")]
    .map((value) => value.normalize("NFC").trim())
    .filter((value) => value && !/[\t\r\n]/u.test(value) && value.toLowerCase() !== canonical.toLowerCase());
  const aliases = [...new Map(variants.map((value) => [value.toLowerCase(), value])).values()];
  aliases.sort((left, right) => left.localeCompare(right, "en"));
  return { name: canonical, aliases };
}

/** Classify one GeoNames row without guessing an unknown subdivision or accepting historical features. */
export function convertRow(line, countryCode, subdivisions) {
  const row = line.split("\t");
  if (row.length !== 19 || !/^[0-9]+$/.test(row[0]) || row[8] !== countryCode) throw new Error("Malformed GeoNames row");
  if (row[6] !== "P") return { excluded: "nonPopulatedFeature" };
  if (!featureCodes.includes(row[7])) return { excluded: "unsupportedPopulatedFeature" };
  const subdivision = subdivisions.find((item) => item.sourceCode === row[10]);
  if (!subdivision) return { excluded: "unmappedSubdivision" };
  const latitude = Number(row[4]);
  const longitude = Number(row[5]);
  if (!row[4] || !row[5] || !Number.isFinite(latitude) || !Number.isFinite(longitude)
    || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) throw new Error(`Invalid point: ${row[0]}`);
  const names = normalizedNames(row[1], row[2], row[3]);
  const slug = names.name.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "locality";
  return { record: {
    id: localityId(row[0]), name: names.name, slug,
    ...(names.aliases.length ? { aliases: names.aliases } : {}), countryCode,
    admin1: { code: subdivision.code, name: subdivision.name }, kind: "populated-place", designation: row[7], status: "active", searchTier: 3,
    coordinates: { latitude, longitude, source: "geonames" }, sourceMappings: { geonames: { geonameId: row[0] } }
  } };
}

/** Keep prior IDs and retain disappeared source records as deprecated rather than deleting references. */
export function reconcile(records, previous, release) {
  const prior = new Map(previous.map((record) => [record.sourceMappings.geonames.geonameId, record]));
  const seen = new Set();
  const result = records.map((record) => {
    const key = record.sourceMappings.geonames.geonameId;
    if (seen.has(key)) throw new Error(`Duplicate GeoNames key: ${key}`);
    seen.add(key);
    return { ...record, id: prior.get(key)?.id ?? record.id };
  });
  for (const [key, record] of prior) {
    if (!seen.has(key)) result.push({ ...record, status: "deprecated", deprecatedAt: record.deprecatedAt ?? release });
  }
  return result;
}

/** Order homonyms by canonical name and stable ID without merging them. */
export function compareLocalities(left, right) {
  return left.name.localeCompare(right.name, "en") || left.id.localeCompare(right.id, "en");
}
