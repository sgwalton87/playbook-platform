// @vitest-environment node
import { expect, it, vi } from "vitest";
import { requireUser } from "@/lib/supabase/server";
import { GET, POST } from "@/app/api/record/summary/route";

vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));
const id = "00000000-0000-0000-0000-000000000001";
const body = { id, requestId: crypto.randomUUID(), consent: true, summary: "Science", revision: "2026-01-01T00:00:00Z" };
const request = (payload?: object) => new Request("https://example.org/api/record/summary", {
  headers: { "x-record-owner": id, "Content-Type": "application/json" },
  method: payload ? "POST" : "GET", body: JSON.stringify(payload),
});

it("locks summary reads and commands to the signed-in onboarded owner", async () => {
  const client = {
    from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn(),
    rpc: vi.fn().mockResolvedValue({error:null,data:[{id,summary:"Saved",updated_at:body.revision,private:"hidden"}]}),
  };
  function login(actor: string | null, role = "scholar", onboarding_completed = true) {
    client.maybeSingle.mockResolvedValue({data:{role, onboarding_completed}});
    vi.mocked(requireUser).mockResolvedValue({ user: actor ? {id:actor} : null, supabase:client } as unknown as Awaited<ReturnType<typeof requireUser>>);
  }
  for (const [actor, role, onboarded, status] of [
    [null,"scholar",true,401], [crypto.randomUUID(),"scholar",true,403],
    [id,"mentor",true,403], [id,"scholar",false,403],
  ] as const) {
    login(actor, role, onboarded);
    expect((await GET(request())).status).toBe(status);
    expect((await POST(request(body))).status).toBe(status);
  }
  expect(client.rpc).not.toHaveBeenCalled();
  login(id);
  for (const change of [{consent:false},{verified:true},{summary:42},{summary:" "},{revision:"bad"}]) {
    expect((await POST(request({...body,...change}))).status).toBe(400);
  }
  expect(client.rpc).not.toHaveBeenCalled();
  client.maybeSingle.mockResolvedValueOnce({data:{role:"scholar",onboarding_completed:true}})
    .mockResolvedValueOnce({data:{role:"scholar",onboarding_completed:false}});
  const revoked = await GET(request());
  expect(revoked.status).toBe(403);
  expect(await revoked.json()).toEqual({});
  const response = await GET(request());
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toEqual({record:{id, summary:"Saved", revision:body.revision}});
  expect(client.rpc).toHaveBeenCalledWith("read_record_summary", {expected_owner:id});
  expect((await POST(request(body))).status).toBe(200);
  expect(client.rpc).toHaveBeenCalledWith("correct_record_summary", {
    target:id, revision:body.revision, request_key:body.requestId, proposed:"Science", consent:true,
  });
  client.rpc.mockResolvedValue({error:{code:"P0001"}});
  expect((await POST(request(body))).status).toBe(409);
});

it("distinguishes a withheld Record from an eligible empty one", async () => {
  const client = {
    from: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({data:{role:"scholar",onboarding_completed:true}}),
    rpc: vi.fn().mockResolvedValueOnce({error:{code:"42501"}})
      .mockResolvedValueOnce({data:[]})
      .mockResolvedValueOnce({error:{code:"PGRST202"}})
      .mockResolvedValueOnce({data:[{id},{id}]}),
  };
  vi.mocked(requireUser).mockResolvedValue({user:{id},supabase:client} as unknown as Awaited<ReturnType<typeof requireUser>>);
  const denied = await GET(request());
  expect(denied.status).toBe(403);
  expect(denied.headers.get("cache-control")).toContain("no-store");
  expect(await denied.json()).toEqual({});
  const empty = await GET(request());
  expect(empty.status).toBe(200);
  expect(await empty.json()).toEqual({record:null});
  expect((await GET(request())).status).toBe(503);
  expect((await GET(request())).status).toBe(409);
});
