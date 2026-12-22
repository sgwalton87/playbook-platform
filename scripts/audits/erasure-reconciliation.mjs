// Offline reconciliation of opaque references only. No data access, erasure or certification.
const groups = ["access", "content", "shared", "processors", "backups", "identity"];
const id = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value);
export function reconcileErasure(plan, receipts, now = Date.now()) {
  if (!id(plan?.caseId) || !id(plan.subjectId) || !id(plan.approvalId) ||
      !Array.isArray(plan.items) || !Array.isArray(receipts) || !Number.isFinite(now)) return "hold";
  const pending = new Map();
  for (const item of plan.items) {
    if (!id(item?.ref) || pending.has(item.ref) || !groups.includes(item.group)) return "hold";
    pending.set(item.ref, item.group);
  }
  if (new Set(pending.values()).size !== groups.length) return "hold";
  const seen = new Set();
  let restricted = false;
  for (const row of receipts) {
    if (row?.caseId !== plan.caseId || row.subjectId !== plan.subjectId || row.approvalId !== plan.approvalId ||
        !pending.has(row.ref) || !id(row.proof) || seen.has(row.proof) || row.readback !== true) return "hold";
    const group = pending.get(row.ref);
    if (row.result === "restricted") {
      if (group === "access" || !id(row.basis) || !id(row.owner) || !id(row.releaseCondition) ||
          !Number.isSafeInteger(row.reviewAt) || row.reviewAt <= now || row.reviewAt > now + 30*86400000) return "hold";
      restricted = true;
    } else if (row.result !== (group === "access" ? "revoked" : "removed")) return "hold";
    seen.add(row.proof);
    pending.delete(row.ref);
  }
  return pending.size ? "hold" : restricted ? "exceptions-open" : "ready-for-review";
}
