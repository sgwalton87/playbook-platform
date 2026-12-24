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
      typeof row.at === "string" && Number.isFinite(Date.parse(row.at)))) {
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
