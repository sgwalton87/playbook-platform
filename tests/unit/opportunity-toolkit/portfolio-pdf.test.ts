// @vitest-environment node
import { execFileSync } from "node:child_process";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/portfolio/pdf/route";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: session }));
const owner = { id: "maple", is_active: true, onboarding_completed: true, role: "scholar" };
function setup(changes = {}) {
  const profile = vi.fn().mockResolvedValue({ data: { ...owner, ...changes } });
  session.mockResolvedValue({ user: { id: owner.id }, supabase: {
    from: (table: string) => {
      expect(table).toBe("profiles");
      return { select: () => ({ eq: () => ({ maybeSingle: profile }) }) };
    },
  } });
  return profile;
}

const draft = {
  scholarId: owner.id, scholarName: "River Example", targetUse: "scholarship",
  headline: "Community volunteer", sections: [
    { title: "Projects", text: "Restored a school garden" },
    { title: "Education", text: "Fictional Academy" },
  ], goals: "Study ecology", proudMoments: "Organized a seed exchange",
};
const send = (changes = {}, type = "application/json", raw?: string) =>
  POST(new NextRequest("https://example.invalid/api/portfolio/pdf", {
    method: "POST", headers: { "Content-Type": type }, body: raw ?? JSON.stringify({ ...draft, ...changes }),
  }));
async function denied(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("Cache-Control")).toContain("no-store");
  expect(response.headers.has("Content-Disposition")).toBe(false);
  expect(await response.text()).not.toMatch(/River Example|school garden|private failure/);
}
it("requires a session", async () => {
  session.mockResolvedValueOnce({ user: null });
  await denied(await send(), 401);
});
it("rejects a draft from another account", async () => {
  setup();
  await denied(await send({ scholarId: "pine" }), 403);
});
it.each([{is_active: false}, {is_active: null}, {onboarding_completed:false},
  {role:"mentor"}, {role:"admin",profile_mode:"scholar"}, {id:"pine"}])(
  "denies an ineligible profile %#", async change => {
    setup(change);
    await denied(await send(), 403);
  });
it("withholds a finished PDF if the learner pathway changed", async () => {
  setup({profile_mode:"transition-youth"}).mockResolvedValueOnce({data:owner});
  await denied(await send(), 403);
});
it("keeps session failures private", async () => {
  session.mockRejectedValueOnce(new Error("private failure"));
  await denied(await send(), 503);
});
it.each([
  { scholarName: " " }, { targetUse: "other" }, { sections: [] },
  { sections: [draft.sections[0],draft.sections[0]] },
  { sections: [{title:"Private notes",text:"hidden"}] },
  { sections: [{title:"Education",text:"  "}] },
  { sections: [{...draft.sections[0], private:"extra"}] },
  { goals: ["hidden"] }, { recommendationLetter: "Not authorized" }, { scholarName:"One\nTwo" },
])("rejects invalid or unselected content %#", async change => {
  setup();
  await denied(await send(change), 400);
});
it("rejects malformed JSON", async () => { setup(); await denied(await send({}, undefined, "{"), 400); });
it("requires JSON", async () => { setup(); await denied(await send({}, "text/plain"), 415); });
it("limits request bytes without a content length", async () => {
  setup();
  await denied(await send({ goals: "a".repeat(65537) }), 413);
});
it.each(["scholar", "scholar-athlete", "transition-youth"])("renders a real private PDF for %s", async role => {
  const profile = setup({role});
  const result = await send();
  expect(result.status).toBe(200);
  expect(result.headers.get("content-type")).toBe("application/pdf");
  expect(result.headers.get("content-disposition")).toBe('attachment; filename="Playbook-Portfolio.pdf"');
  expect(result.headers.get("cache-control")).toContain("no-store");
  expect(profile).toHaveBeenCalledTimes(2);
  const bytes = Buffer.from(await result.arrayBuffer());
  expect(bytes.subarray(0,5).toString()).toBe("%PDF-");
  expect(bytes.subarray(-12).toString()).toContain("%%EOF");
});

it("renders the selected sections in order with a draft notice on every page", async () => {
  setup();
  const result = await send({
    sections: [{title: "Projects", text: "Garden task\n".repeat(95) + "Final garden task"}, draft.sections[1]],
    proudMoments: "",
  });
  expect(result.status).toBe(200);
  const bytes = Buffer.from(await result.arrayBuffer());
  const pageCount = bytes.toString("latin1").match(/\/Type\s*\/Page\b/g)?.length ?? 0;
  expect(pageCount).toBeGreaterThan(1);
  // Optional independent extraction on systems with Poppler installed.
  if (process.env.PLAYBOOK_PACKET_TEXT_CHECK === "1") {
    const text = execFileSync("pdftotext", ["-", "-"], {input: bytes, encoding: "utf8"});
    expect(text.match(/Unverified/g)).toHaveLength(pageCount);
    expect(text).toMatch(/River Example[\s\S]*Projects[\s\S]*Final garden task[\s\S]*Education[\s\S]*Fictional Academy[\s\S]*Study ecology/);
    expect(text).not.toMatch(/What I am proud of|Recommendation Letter|maple|scholarId/);
  }
});
it("rejects a section beyond the form limit", async () => {
  setup();
  await denied(await send({sections:[{title:"Skills", text:"a".repeat(1601)}]}),400);
});
