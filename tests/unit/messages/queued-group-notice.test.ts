// @vitest-environment node
import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/notifications/route";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: auth }));

it("skips event publication and materialization when the queued notice lost authority", async () => {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    limit: async () => ({ data: [{
      id: "stale-group-notice",
      event_key: "message:synthetic",
      event_type: "message",
      event_payload: { href: "/messages?group=fixture" },
      attempt_count: 0,
    }] }),
  };
  const rpc = vi.fn().mockResolvedValue({ data: false, error: null });
  const from = vi.fn(() => query);
  auth.mockResolvedValue({ user: { id: "synthetic-viewer" }, supabase: { from, rpc } });

  const response = await POST();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ processed: 1, delivered: 0, suppressed: 1, digestQueued: 0, failed: 0 });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("check_notification_delivery", { requested_outbox_id: "stale-group-notice" });
  expect(from).toHaveBeenCalledExactlyOnceWith("pbos_notification_outbox");
});
