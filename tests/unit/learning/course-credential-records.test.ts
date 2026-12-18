import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { activeCourseCredentials, loadCourseCredentialRecords, loadSingleCourseCredentialRecord } from "@/lib/scholar/course-credential-records";

const meta = {standing:"active", standing_version:0, standing_since:"2026-12-18T00:00:00Z"} as const;
function reader(pages: unknown[]) {
  const rpc=vi.fn(async () => pages.shift());
  return {client:{rpc} as unknown as SupabaseClient,rpc};
}

it("uses the owner-bound standing projection across page boundaries without disclosing raw evidence", async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ ...meta,id:`a${String(i).padStart(3, "0")}` }));
  const last = { ...meta,id:"b",credential_name:"A course",issued_at:"2026-12-18",private_note:"excluded" };
  const {client,rpc}=reader([{data:first},{data:[last]}]);
  const rows=await loadCourseCredentialRecords(client,"fictional-scholar");
  expect(rows).toHaveLength(101);
  expect(rows.at(-1)).toEqual({...meta,id:"b",credential_name:"A course",issued_at:"2026-12-18"});
  expect(rpc.mock.calls).toEqual([
    ["read_my_course_credential_standing",{p_expected_owner:"fictional-scholar",p_after:null,p_course:null,p_fields:"basic"}],
    ["read_my_course_credential_standing",{p_expected_owner:"fictional-scholar",p_after:"a099",p_course:null,p_fields:"basic"}],
  ]);
});

it("does not fall back to issuance if standing is unavailable or invalid", async () => {
  for (const bad of [{data:[{id:"a"}]},{data:[{...meta,id:"a",standing:"withdrawn"}]},{error:"provider secret"},{data:null}]) {
    const {client}=reader([bad]);
    await expect(loadCourseCredentialRecords(client,"scholar")).rejects.toThrow("Course credential records unavailable.");
  }
});

it("rejects missing owners and duplicate issuance for a single course", async () => {
  const {client,rpc}=reader([{data:[{...meta,id:"a"},{...meta,id:"b"}]}]);
  await expect(loadCourseCredentialRecords(client," ")).rejects.toThrow("Course credential records unavailable.");
  expect(rpc).not.toHaveBeenCalled();
  await expect(loadSingleCourseCredentialRecord(client,"scholar","money-in-the-game","id"))
    .rejects.toThrow("Course credential records unavailable.");
  expect(rpc).toHaveBeenCalledWith("read_my_course_credential_standing",expect.objectContaining({
    p_expected_owner:"scholar",p_course:"money-in-the-game",p_fields:"id",
  }));
});

it("retains withdrawn history while excluding it from active evidence", async () => {
  const {client}=reader([{data:[
    {...meta,id:"a",completed_modules:2},
    {...meta,id:"b",standing:"withdrawn",standing_version:1},
  ]}]);
  const history=await loadCourseCredentialRecords(client,"scholar",{fields:"evidence"});
  expect(history.map(row=>row.standing)).toEqual(["active","withdrawn"]);
  expect(history[0].evidence).toEqual({completed_modules:2});
  expect(activeCourseCredentials(history).map(row=>row.id)).toEqual(["a"]);
});
