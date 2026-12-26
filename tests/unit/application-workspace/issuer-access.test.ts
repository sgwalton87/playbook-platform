// @vitest-environment node
import { expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/record/issuer/route";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: session }));
const endpoint = "https://example.invalid/api/record/issuer";
const id = crypto.randomUUID();
const assignment = {
  scope_id: id, achievement_title: "Music", evidence_title: "Recital",
  issued: false, expires_at: "2099-01-01T00:00:00Z",
};

function setup() {
  const rpc = vi.fn().mockResolvedValue({ data: [assignment] });
  session.mockResolvedValue({ user: { id: "issuer" }, supabase: { rpc } });
  return rpc;
}

const submit = (suffix = "") => POST(new Request(endpoint + suffix, {
  method: "POST", headers: { "content-type": "application/json", "x-record-owner": "issuer" },
  body: JSON.stringify({ confirm: true, id, approve: true }),
}));

for (const [name, run] of Object.entries({ list: () => GET(new Request(endpoint)), decide: () => submit() })) {
  it(name + " returns a private denial when the assignment lookup denies access", async () => {
    const rpc = setup();
    rpc.mockResolvedValueOnce({ error: { code: "42501", message: "private" }, data: [assignment] });
    const response = await run();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({});
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it(name + " withholds details on a transport failure", async () => {
    const rpc = setup();
    rpc.mockRejectedValueOnce(new Error("private"));
    const response = await run();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({});
    expect(rpc).toHaveBeenCalledTimes(1);
  });
}

it("rejects an ambiguous decision URL before loading assignments", async () => {
  const rpc = setup();
  expect((await submit("?approve=false")).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
});

it("never reports or retries an unconfirmed decision after losing the response", async () => {
  const rpc = setup();
  rpc.mockResolvedValueOnce({ data: [assignment] }).mockRejectedValueOnce(new Error("private"));
  const response = await submit();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({});
  expect(rpc).toHaveBeenCalledTimes(2);
});
