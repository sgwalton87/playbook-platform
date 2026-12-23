import assert from "node:assert/strict";

// Match the public shape of the private export, with no raw data in assertion messages.
export function verifyPortableScope(path, data, expectedBadges) {
  const full = path === "record/export";
  assert.ok(full || path === "record/learning", "Unknown export");
  const fields = {
    requirements: ["sourceId","subject","yearsCompleted","yearsRequired"],
    credentials: ["sourceId","name","issuedAt","courseSlug"],
    badges: ["sourceId","name"],
  };
  if (full) {
    fields.activities = ["sourceId","name","hours"];
    fields.achievements = ["sourceId","title","category","description","savedAt"];
  }
  const shape = (value, keys) => value && typeof value === "object" && !Array.isArray(value) &&
    keys.length === Object.keys(value).length && keys.every(k => Object.hasOwn(value,k));
  const keys = ["version",...Object.keys(fields),...(full ? ["summary","exportedAt"] : [])];
  assert.ok(shape(data,keys) && data.version === 1, "Incomplete or unexpected export");
  if (full) {
    assert.ok(typeof data.exportedAt === "string" && Number.isFinite(Date.parse(data.exportedAt)), "Missing export date");
    assert.ok(data.summary === null || typeof data.summary === "string", "Invalid summary");
  }
  for (const [section, allowed] of Object.entries(fields)) {
    const rows = data[section];
    assert.ok(Array.isArray(rows) && rows.every(row => shape(row,allowed) &&
      typeof row.sourceId === "string" && row.sourceId.trim() &&
      Object.values(row).every(value => value === null || ["string","number"].includes(typeof value))),
    "Missing section, malformed row or unexpected private field");
    assert.ok(new Set(rows.map(row=>row.sourceId)).size === rows.length, "Duplicate occurrence");
  }
  const expected = new Map(expectedBadges.map(row=>[row.id,row.badge_name]));
  assert.ok(expected.size > 0 && expected.size === expectedBadges.length &&
    expected.size === data.badges.length && data.badges.every(row =>
      expected.has(row.sourceId) && expected.get(row.sourceId) === row.name), "Owner badge set mismatch");
}
