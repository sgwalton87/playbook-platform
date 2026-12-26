import { receiptInstant } from "@/lib/trust/communityReceipt";
import { COMMUNITY_POLICY_VERSION } from "@/lib/trust/communityStandards";

type Action = "read" | "accept" | "decline";
type Client = {
  rpc: (name: "onboarding_safety_choice", args: {
    expected_owner: string; expected_role: string; expected_version: string; choice: Action; prior_receipt: string | null;
  }) => PromiseLike<{ data: unknown; error: unknown }>;
};
export type SafetyChoice = {
  owner: string;
  role: string;
  version: string;
  receipt: string | null;
  at: string | null;
  decision: "review" | "accept" | "decline";
};

export async function safetyChoice(client: Client, owner: string, role: string,
  choice: Action = "read", previous: string | null = null): Promise<SafetyChoice> {
  const { data, error } = await client.rpc("onboarding_safety_choice", {
    expected_owner: owner, expected_role: role, expected_version: COMMUNITY_POLICY_VERSION,
    choice, prior_receipt: previous,
  });
  const row = data as Partial<SafetyChoice> | null;
  if (error || !row || row.owner !== owner || row.role !== role || row.version !== COMMUNITY_POLICY_VERSION ||
    !["review", "accept", "decline"].includes(row.decision ?? "") ||
    (choice !== "read" && row.decision !== choice) ||
    !(row.decision === "review" && row.receipt === null && row.at === null ||
      typeof row.receipt === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(row.receipt) &&
      receiptInstant(row.at) !== null)) {
    throw new Error("We couldn’t confirm your safety choice. Check your account and reload.");
  }
  return row as SafetyChoice;
}

export async function hasSafetyAcceptance(client: Client, owner: string, role: string, receipt: string | null): Promise<boolean> {
  if (!receipt) return false;
  try {
    const current = await safetyChoice(client, owner, role);
    return current.decision === "accept" && current.receipt === receipt;
  } catch {
    return false;
  }
}

// Bound each request independently. A timeout cannot cancel a server-side
// decision, so only a new read can reconcile an uncertain response.
export async function onboardingChoice(client: Client, owner: string, role: string,
  choice: Action = "read", receipt: string | null = null): Promise<SafetyChoice> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      safetyChoice(client, owner, role, choice, receipt),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Agreement check timed out.")), 120_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function confirmOnboardingChoice(client: Client, previous: SafetyChoice,
  decision: "accept" | "decline", active: () => boolean): Promise<SafetyChoice> {
  if (!active() || previous.version !== COMMUNITY_POLICY_VERSION) throw new Error("Session changed.");
  const { owner, role } = previous;
  const saved = previous.decision === decision ? previous :
    await onboardingChoice(client, owner, role, decision, previous.receipt);
  if (!active()) throw new Error("Session changed.");
  // Only a repeat of the same choice may keep its immutable event ID.
  if (previous.decision !== decision && saved.receipt?.toLowerCase() === previous.receipt?.toLowerCase()) {
    throw new Error("Agreement changed. Review the current receipt.");
  }
  const current = await onboardingChoice(client, owner, role);
  if (!active() || current.decision !== decision || current.receipt !== saved.receipt || receiptInstant(current.at) !== receiptInstant(saved.at)) {
    throw new Error("Agreement changed. Review the current receipt.");
  }
  return current;
}
