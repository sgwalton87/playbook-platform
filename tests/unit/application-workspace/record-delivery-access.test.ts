// @vitest-environment node
import { expect, it, vi } from "vitest";
import { GET as download, POST as unofficial } from "@/app/api/record/export/route";
import { GET as learning } from "@/app/api/record/learning/route";
import { GET as preview } from "@/app/api/record/public-preview/route";
import { POST as transcript } from "@/app/api/record/transcript/route";

const { session, render } = vi.hoisted(() => ({
  session: vi.fn(), render: vi.fn(async () => new Uint8Array([1, 2])),
}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: session }));
vi.mock("@/lib/scholar/transcriptPdf", () => ({ transcriptPdf: render }));
vi.mock("@/lib/scholar/digitalRecordPdf", () => ({ unofficialRecordPdf: render }));

const owner = { id: "owner", role: "scholar", onboarding_completed: true, is_active: true };
const url = "https://example.invalid/api/record/";
const headers = { "x-record-owner": owner.id };
const pdf = (path: string) => new Request(url + path, {
  method: "POST", body: new URLSearchParams({ owner: owner.id, mode: "inline" }),
});
const requests = {
  learning: () => learning(new Request(url + "learning", { headers })),
  preview: () => preview(new Request(url + "public-preview?field=sport", { headers })),
  record: () => download(new Request(url + "export", { headers })),
  resume: () => download(new Request(url + "export", { headers: { ...headers, "x-record-purpose": "resume" } })),
  transcript: () => transcript(pdf("transcript")),
  unofficial: () => unofficial(pdf("export")),
};

function setup() {
  render.mockClear();
  const authority = vi.fn().mockResolvedValue({ data: owner });
  const read = vi.fn();
  function from(table: string) {
    let fields = "";
    const data = table === "learning_credentials" ? [{ id: "one", credential_name: "Writing" }] : [];
    const query = {
      select(value: string) {
        fields = value;
        if (table !== "profiles" || !fields.includes("role")) read(table);
        return query;
      },
      eq: () => query, order: () => query, is: () => query, limit: () => query, range: () => query,
      single: () => ({ data: { full_name: "Example Learner" } }),
      maybeSingle: () => fields === "sport,position" ? { data: { sport: "Basketball" } } : authority(fields),
      data, count: data.length, error: null,
    };
    return query;
  }
  session.mockResolvedValue({ user: { id: owner.id }, supabase: { from } });
  return { authority, read };
}

for (const [label, run] of Object.entries(requests)) {
  it(label + " serves a stable onboarded learner", async () => {
    setup();
    expect((await run()).status).toBe(200);
  });
  for (const change of [{ is_active: false }, { is_active: null }, { id: "other" },
    { role: "admin", profile_mode: "scholar" }]) {
    it(label + " refuses before private reads for " + JSON.stringify(change), async () => {
      const { authority, read } = setup();
      authority.mockResolvedValue({ data: { ...owner, ...change } });
      const response = await run();
      expect([response.status, read.mock.calls.length, render.mock.calls.length]).toEqual([403, 0, 0]);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
    });
  }
  for (const change of [{ role: "transition-youth" }, { is_active: false }]) {
    it(label + " withholds the completed result on " + JSON.stringify(change), async () => {
      const { authority, read } = setup();
      authority.mockResolvedValueOnce({ data: owner });
      if (label === "unofficial") authority.mockResolvedValueOnce({ data: owner });
      authority.mockResolvedValue({ data: { ...owner, ...change } });
      const response = await run();
      expect(read).toHaveBeenCalled();
      if (label === "unofficial" || label === "transcript") expect(render).toHaveBeenCalledOnce();
      expect(response.status).toBe(403);
      expect(response.headers.has("content-disposition")).toBe(false);
      expect(await response.text()).not.toMatch(/Writing|Basketball|Example Learner/);
      expect(authority).toHaveBeenCalledWith("id,is_active,role,profile_mode,onboarding_completed");
    });
  }
}
