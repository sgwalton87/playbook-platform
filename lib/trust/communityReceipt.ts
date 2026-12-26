import { COMMUNITY_POLICY_VERSION } from "./communityStandards";

// Supabase may return the same instant in UTC or with a numeric offset.
// Keep the fractional component through PostgreSQL microsecond precision.
export function receiptInstant(value: unknown) {
  if (typeof value !== "string") return null;
  const parts = /^(\d{4}-\d\d-\d\d)T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,6}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!parts || !Number.isFinite(Date.parse(value)) ||
      new Date(parts[1]).toISOString().slice(0,10) !== parts[1]) return null;
  return [Math.floor(Date.parse(value)/1000), (parts[3] ?? "").padEnd(6,"0")].join(".");
}

export function readCommunityStatus(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const receipt = value as Record<string, unknown>;
  if (receipt.version !== COMMUNITY_POLICY_VERSION || typeof receipt.accountId !== "string" ||
      !receipt.accountId.trim()) return null;
  if (receipt.accepted === false && receipt.acceptedAt === null) return {accountId:receipt.accountId, accepted:false};
  if (receipt.accepted === true && receiptInstant(receipt.acceptedAt)) return {accountId:receipt.accountId, accepted:true};
  return null;
}
