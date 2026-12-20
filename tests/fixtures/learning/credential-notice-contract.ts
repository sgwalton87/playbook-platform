// Test-only model. Never import from application code or connect to an actual notification provider.
type Scope = { proposal: string; revision: number; recipient: string };
type Notice = Scope & { receipt: string; state: "queued" | "accessible" | "blocked"; at: number };
type Window = { observedAt: number; minResponseMs: number; extensionUntil?: number };
type Outcome = { status: "hold" | "awaiting-response" | "human-review"; dueAt: number | null };
const hold: Outcome = { status: "hold", dueAt: null };
const timestamp = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function fictionalNoticeWindow(scope: Scope, receipts: Notice[], window: Window): Outcome {
  if (!timestamp(window.observedAt) || !Number.isSafeInteger(window.minResponseMs) ||
      window.minResponseMs <= 0 || (window.extensionUntil !== undefined && !timestamp(window.extensionUntil))) return hold;

  const observed = new Map<string, Notice>();
  for (const row of receipts) {
    if (row.proposal !== scope.proposal || row.revision !== scope.revision || row.recipient !== scope.recipient) continue;
    if (!row.receipt || !timestamp(row.at) || row.at > window.observedAt) return hold;
    const prior = observed.get(row.receipt);
    if (prior && (prior.at !== row.at || prior.state !== row.state)) return hold;
    if (!prior) observed.set(row.receipt, row);
  }

  const matching = [...observed.values()];
  // Once access is disputed, resume only through a new reviewed proposal/notice revision, never through retry.
  if (matching.some(row => row.state === "blocked")) return hold;
  const delivered = matching.filter(row => row.state === "accessible").sort((a,b) => a.at-b.at)[0];
  if (!delivered) return hold;
  const dueAt = Math.max(delivered.at + window.minResponseMs, window.extensionUntil ?? 0);
  if (!timestamp(dueAt)) return hold;
  return { status: window.observedAt < dueAt ? "awaiting-response" : "human-review", dueAt };
}
