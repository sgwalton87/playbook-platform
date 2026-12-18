import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { loadCourseCredentialRecords, loadSingleCourseCredentialRecord } from "@/lib/scholar/course-credential-records";

function reader(pages: unknown[]) {
  const lookups = { from: vi.fn(), select: vi.fn(), eq: vi.fn(), gt: vi.fn(), order: vi.fn(), limit: vi.fn() };
  const query = { ...lookups, then: (resolve: (result: unknown) => unknown) => Promise.resolve(pages.shift()).then(resolve) };
  for (const fn of Object.values(lookups)) fn.mockReturnValue(query);
  return { client: query as unknown as SupabaseClient, lookups };
}

it("reads only issuance fields for the signed-in owner across a page boundary", async () => {
  const first = Array.from({ length: 100 }, (_, index) => ({ id: `a${String(index).padStart(3, "0")}` }));
  const last = { id: "b", credential_name: "A course", issued_at: "2026-12-18", private_note: "excluded" };
  const { client, lookups } = reader([{ data: first }, { data: [last] }]);
  const records = await loadCourseCredentialRecords(client, "fictional-scholar");
  expect(records).toHaveLength(101);
  expect(records.at(-1)).toEqual({ id: "b", credential_name: "A course", issued_at: "2026-12-18" });
  expect(lookups.eq.mock.calls).toEqual([["user_id", "fictional-scholar"], ["user_id", "fictional-scholar"]]);
  expect(lookups.select).toHaveBeenCalledWith("id,credential_name,issued_at");
  expect(lookups.gt).toHaveBeenCalledExactlyOnceWith("id", "a099");
});

it("fails closed rather than returning partial records or copying a provider error", async () => {
  const first = Array.from({ length: 100 }, (_, index) => ({ id: `a${String(index).padStart(3, "0")}` }));
  for (const bad of [{ data: [{ id: "a099" }] }, { error: "private detail" }, { data: null }]) {
    const { client } = reader([{ data: first }, bad]);
    await expect(loadCourseCredentialRecords(client, "fictional-scholar")).rejects.toThrow("Course credential records unavailable.");
  }
});

it("refuses a missing owner before making a request", async () => {
  const { client, lookups } = reader([]);
  await expect(loadCourseCredentialRecords(client, " ")).rejects.toThrow("Course credential records unavailable.");
  expect(lookups.from).not.toHaveBeenCalled();
});

it("uses an exact course and minimum fields for NIL's issuance lookup", async () => {
  const { client, lookups } = reader([{ data: [{ id: "a" }] }]);
  expect((await loadSingleCourseCredentialRecord(client, "scholar", "money-in-the-game", "id"))?.id).toBe("a");
  expect(lookups.eq.mock.calls).toEqual([["user_id", "scholar"], ["course_slug", "money-in-the-game"]]);
  expect(lookups.select).toHaveBeenCalledWith("id");
});

it("treats conflicting issuance rows as unavailable rather than picking one", async () => {
  const { client } = reader([{ data: [{ id: "a" }, { id: "b" }] }]);
  await expect(loadSingleCourseCredentialRecord(client, "scholar", "money-in-the-game")).rejects.toThrow(
    "Course credential records unavailable.",
  );
});

it("includes evidence only when explicitly requested for learner-facing history", async () => {
  const row = { id: "one", course_slug: "finance", credential_name: "Money Lab", issued_at: "2026-12-18", evidence: { completed_modules: 2 } };
  const { client, lookups } = reader([{ data: [row] }, { data: [row] }]);
  expect(await loadCourseCredentialRecords(client, "scholar", { fields: "evidence" })).toEqual([row]);
  expect(await loadCourseCredentialRecords(client, "scholar", { fields: "course" })).toEqual([
    { id: "one", course_slug: "finance", credential_name: "Money Lab", issued_at: "2026-12-18" },
  ]);
  expect(lookups.select.mock.calls).toEqual([
    ["id,credential_name,issued_at,course_slug,evidence"], ["id,credential_name,issued_at,course_slug"],
  ]);
});
