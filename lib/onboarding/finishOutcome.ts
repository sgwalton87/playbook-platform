import { getRoleOnboardingCompletionContract } from "./completionRegistry";
import type { PlaybookRole } from "@/lib/roles/registry";

export type FinishOutcome = "complete" | "pending-pbos-activation" | "relationship-gated" |
  "authority-pending" | "uncertain" | "mismatch" | "review" | "incomplete" | "recorded";

function timestamp(value: unknown) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value));
}

export function finishOutcome(role: PlaybookRole, status: number, value: unknown): FinishOutcome {
  if (!value || typeof value !== "object") return "uncertain";
  const result = value as Record<string, unknown>;
  const contract = getRoleOnboardingCompletionContract(role);
  if (result.destination !== contract.destination || result.role !== role) return "mismatch";
  if (result.ok !== true || !timestamp(result.onboardingCompletedAt)) return "uncertain";
  if (status === 200 && contract.state === "implemented" && result.activationState === undefined) return "complete";
  const pending = contract.state === "implemented" ? "pending-pbos-activation" : contract.state;
  return status === 202 && result.onboardingSubmitted === true && result.activationState === pending
    ? pending : "uncertain";
}

// A profile timestamp can establish that setup was recorded. It cannot
// establish activation or grant any relationship or institutional authority.
export function recordedSetup(owner: string, role: PlaybookRole, value: unknown): FinishOutcome {
  if (!value || typeof value !== "object") return "uncertain";
  const row = value as Record<string, unknown>;
  if (row.id !== owner || row.is_active !== true || (row.profile_mode ?? row.role) !== role) return "uncertain";
  if (row.onboarding_completed === true && timestamp(row.onboarding_completed_at)) return "recorded";
  return row.onboarding_completed === false && row.onboarding_completed_at === null ? "incomplete" : "uncertain";
}

// Bound both response headers and body, even if the underlying task ignores
// cancellation. Never use an abort as proof that a server write rolled back.
export async function boundedSetup<T>(request: AbortController, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const timer = setTimeout(() => request.abort(), 120_000);
  try {
    return await Promise.race([
      new Promise<never>((_, reject) => {
        request.signal.addEventListener("abort", () => reject(new Error("Setup interrupted")), {once:true});
      }),
      run(request.signal),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
