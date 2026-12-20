import { expect, it, vi } from "vitest";
import { GET } from "@/app/record/shared/[token]/route";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/supabase/publicConfig", () => ({
  getPlaybookPublicSupabaseConfig: () => ({ url: "http://127.0.0.1", publishableKey: "synthetic" }),
}));

const token = "00000000-0000-4000-8000-000000000001";
const request = new Request(`http://localhost/record/shared/${token}`);
const context = { params: Promise.resolve({ token }) };

it("renders dated reviewed evidence without exposing internal provenance or raw markup", async () => {
  rpc.mockResolvedValueOnce({
    data: [{
      field: "service_title",
      value: "Community <project>",
      provenance: {
        schemaVersion: "record-publication-provenance.v1",
        source: "reviewed-record-evidence",
        sourceReviewedOn: "2026-12-17",
        generatedOn: "2026-12-18",
        engineVersion: "record-publication.v1",
        sourceId: "private-fixture-only",
      },
    }],
  });
  const response = await GET(request, context);
  const html = await response.text();
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(html).toContain("Community &lt;project&gt;");
  expect(html).toContain("reviewed on 2026-12-17");
  expect(html).toContain("Published on 2026-12-18");
  expect(html).toContain("Publication engine: record-publication.v1");
  expect(html).not.toContain("private-fixture-only");
});

it("handles legacy and removed claims without inventing provenance", async () => {
  rpc.mockResolvedValueOnce({ data: [{ field: "project_title", value: "Archived project" }] });
  const legacy = await GET(request, context);
  expect(legacy.status).toBe(200);
  expect(await legacy.text()).toContain("Source details unavailable");

  rpc.mockResolvedValueOnce({ data: null });
  const removed = await GET(request, context);
  expect(removed.status).toBe(404);
  expect(await removed.text()).not.toContain("Archived project");
});

it.each(["course_credential", "course_badge", "credential_standing"])(
  "does not publish unsupported Record field %s, even alongside a reviewed field",
  async (field) => {
    rpc.mockResolvedValueOnce({
      data: [
        { field: "project_title", value: "Example public project" },
        { field, value: "Example private course credential" },
      ],
    });

    const response = await GET(request, context);
    const html = await response.text();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(html).not.toContain("Example private course credential");
    expect(html).not.toContain("Example public project");
  },
);
