// @vitest-environment node
import { expect, it, vi } from "vitest";
import { requireUser } from "@/lib/supabase/server";
import { GET } from "@/app/api/record/achievements/route";

vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

it("enforces learner authority, active ownership and a strict export allowlist", async () => {
  const owner = crypto.randomUUID();
  const get = (search = "") => GET(new Request("https://example.org/api/record/achievements"+search,
    {headers:{"x-record-owner":owner}}));
  const rows = Array.from({length:101}, (_,n) => ({
    id:String(n+1).padStart(8,"0")+"-0000-0000-0000-000000000000", title:"Goal", category:"academic",
    description:null, created_at:null, metadata:"hidden", playbook_records:{profile_id:owner},
  }));
  const db = {
    from:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    is:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),maybeSingle:vi.fn(),
    limit:vi.fn().mockResolvedValue({data:rows}),
  };
  vi.mocked(requireUser).mockResolvedValue({user:{id:owner},supabase:db} as unknown as Awaited<ReturnType<typeof requireUser>>);
  db.maybeSingle.mockResolvedValue({data:{id:owner,is_active:true,role:"mentor",onboarding_completed:true}});
  expect((await get()).status).toBe(403);
  expect(db.limit).not.toHaveBeenCalled();
  db.maybeSingle.mockResolvedValue({data:{id:owner,is_active:true,role:"scholar",onboarding_completed:true}});
  expect((await get("?profile_id="+owner)).status).toBe(400);
  expect((await get("?after=invalid")).status).toBe(400);
  db.maybeSingle.mockResolvedValueOnce({data:{id:owner,is_active:true,role:"scholar",onboarding_completed:true}})
    .mockResolvedValueOnce({data:{id:owner,is_active:true,role:"mentor",onboarding_completed:true}});
  const revoked = await get();
  expect(revoked.status).toBe(403);
  expect(await revoked.json()).toEqual({});
  const result = await get();
  expect(result.headers.get("Cache-Control")).toContain("no-store");
  const data = await result.json();
  expect(db.eq).toHaveBeenCalledWith("playbook_records.profile_id",owner);
  expect(db.eq).toHaveBeenCalledWith("playbook_records.status","active");
  expect(db.is).toHaveBeenCalledWith("playbook_records.deleted_at",null);
  expect(db.is).toHaveBeenCalledWith("deleted_at",null);
  expect(data.items).toHaveLength(100);
  expect(data.next).toBe(rows[99].id);
  expect(JSON.stringify(data)).not.toContain("hidden");
  expect(JSON.stringify(data)).not.toContain(owner);
  db.limit.mockResolvedValue({error:{message:"private error"}});
  const failure = await get();
  expect(failure.status).toBe(503);
  expect(await failure.json()).toEqual({});
});
