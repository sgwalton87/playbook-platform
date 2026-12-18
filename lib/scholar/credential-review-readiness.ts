/**
 * Read-only classification for a credential review packet. It grants no authority
 * and must never be used as the only check before writing a credential decision.
 * Callers must supply a fresh, server-resolved view of a single case revision.
 */
type Receipt = {
  noticeRevision: number;
  responseDueAt: number;
  access: "confirmed" | "disputed" | "unavailable";
};

type Response =
  | { state: "none" }
  | { state: "pending-review"; noticeRevision: number }
  | { state: "reviewed"; noticeRevision: number; reviewedAt: number };

export type CredentialReviewPacket = {
  noticeRevision: number;
  observedAt: number;
  receipt: Receipt | null;
  accommodationPending: boolean;
  response: Response;
};

export type CredentialReviewReadiness =
  | { status: "hold"; reason: "invalid-evidence" | "notice-not-verified" | "accommodation-pending" | "response-not-reviewed" }
  | { status: "awaiting-response"; dueAt: number }
  | { status: "ready-for-human-review" };

const timestamp = (value: number) => Number.isSafeInteger(value) && value >= 0;
const revision = (value: number) => Number.isSafeInteger(value) && value > 0;

export function classifyCredentialReviewPacket(packet: CredentialReviewPacket): CredentialReviewReadiness {
  if (!revision(packet.noticeRevision) || !timestamp(packet.observedAt)) {
    return { status: "hold", reason: "invalid-evidence" };
  }
  const { receipt } = packet;
  if (receipt?.noticeRevision !== packet.noticeRevision || receipt.access !== "confirmed") {
    return { status: "hold", reason: "notice-not-verified" };
  }
  if (!timestamp(receipt.responseDueAt)) return { status: "hold", reason: "invalid-evidence" };
  if (packet.accommodationPending) return { status: "hold", reason: "accommodation-pending" };
  const { response } = packet;
  if (response.state !== "none" && response.noticeRevision !== packet.noticeRevision) {
    return { status: "hold", reason: "invalid-evidence" };
  }
  if (response.state === "pending-review") return { status: "hold", reason: "response-not-reviewed" };
  if (response.state === "reviewed" && (!timestamp(response.reviewedAt) || response.reviewedAt > packet.observedAt)) {
    return { status: "hold", reason: "invalid-evidence" };
  }
  if (packet.observedAt < receipt.responseDueAt) {
    return { status: "awaiting-response", dueAt: receipt.responseDueAt };
  }
  return { status: "ready-for-human-review" };
}
