import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Verify from "@/app/record/verify/page";
import { POST } from "@/app/api/record/seal/route";
import { prepareSupervisorEmail, type Assignment } from "@/lib/playbook-record/supervisor-proof";

const fake = vi.hoisted(() => ({
  auth: vi.fn(), exchange: vi.fn(), mail: vi.fn(), origin: "https://school.example.invalid",
}));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: { auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }) } },
}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: fake.auth }));
vi.mock("@/lib/auth/learner-authority", () => ({ requireLearnerAuthority: vi.fn() }));
vi.mock("@/lib/playbook-record/seal-store", () => ({
  sealStore: () => ({ origin: fake.origin, exchange: fake.exchange }),
}));
vi.mock("@/lib/email/emailService", () => ({ sendPlaybookEmail: fake.mail }));

afterEach(() => {
  cleanup();
  history.replaceState(null, "", "/");
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

it.each([
  ["confirmed", false, 409],
  ["corrections", true, 200],
  ["declined", true, 200],
  ["confirmed", true, 200],
] as const)("renders %s only as acknowledged by the decision route (write %s)", async (decision, saved, status) => {
  vi.stubEnv("DSR_ENABLED", "true");
  vi.stubEnv("VERCEL", undefined);
  const now = Date.now();
  const snapshot: Assignment = {
    id: "assignment-1", supervisor: "supervisor-1", signer: "Test Coach",
    email: "supervisor@example.invalid", revoked: false, authorized: true,
    expiresAt: now + 60_000,
    entry: {
      kind: "activity", name: "Test Scholar", id: "activity-1", owner: "scholar-1",
      title: "Reading club", organization: "Example School", revision: "v1",
      dates: "2026", hours: null, details: "Helped readers",
    },
  };
  const { email, invitation } = prepareSupervisorEmail(snapshot, snapshot.entry.owner, true, fake.origin, now);
  const link = new URL(email.text.split("\n").at(-1)!);
  history.replaceState(null, "", link.pathname + link.hash);
  fake.auth.mockResolvedValue({
    user: { id: snapshot.supervisor, email: snapshot.email, email_confirmed_at: "verified" },
  });
  fake.exchange.mockImplementation(async (op, _actor, input) => {
    if (input.token !== invitation.tokenHash) throw new Error("Wrong invitation");
    if (op === "open") return { snapshot, invitation };
    if (op === "decide") return saved;
    throw new Error("Unexpected operation");
  });
  const statuses: number[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path !== "/api/record/seal") throw new Error("Unexpected path");
    const headers = new Headers(init.headers);
    headers.set("origin", fake.origin);
    const response = await POST(new Request(fake.origin + path, { ...init, headers }));
    statuses.push(response.status);
    return response;
  });
  render(<Verify />);
  fireEvent.click(screen.getByText("Review entry"));
  await screen.findByText("Reading club");
  fireEvent.change(screen.getByRole("combobox"), { target: { value: decision } });
  fireEvent.change(screen.getByRole("textbox"), { target: { value: snapshot.signer } });
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByText("Submit signed decision"));
  await screen.findByText(saved ? /has been recorded/ : /couldn’t confirm/);
  expect(statuses).toEqual([200, status]);
  expect(fake.exchange).toHaveBeenCalledTimes(3);
  expect(fake.exchange).toHaveBeenLastCalledWith("decide", snapshot.supervisor,
    expect.objectContaining({ receipt: expect.objectContaining({ decision, digest: invitation.digest }) }));
  expect(screen.queryByText(/has been recorded/) !== null).toBe(saved);
  expect(location.hash).toBe(saved ? "" : link.hash);
  expect(fake.mail).not.toHaveBeenCalled();
});
