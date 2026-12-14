// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("requires new owner evidence and permits only a return to pending review", async () => {
  const db = new PGlite();
  const sql = (file:string) => readFileSync("supabase/migrations/"+file+".sql","utf8");
  const [owner, stranger, request] = [1,2,3].map(n => "00000000-0000-0000-0000-00000000000"+n);
  const revision = "2026-11-01T00:00:00Z";
  const submit = (at=revision) => db.query("select public.resubmit_community_documents($1,$2) as ok",[request,at]);
  const file = async (id:string, date:string) => {
    await db.exec(`reset role;
      insert into storage.objects values ('community-verification-evidence',
        '${id}/organization-${request}.pdf','${date}','{"mimetype":"application/pdf","size":200}');
      set role authenticated;`);
  };
  try {
    await db.exec(`create schema auth; create schema private; create schema storage;
      create role anon; create role authenticated;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
      create table profiles(id uuid primary key,role text,profile_mode text,requested_role text,onboarding_completed boolean);
      insert into profiles(id,role,onboarding_completed) values ('${owner}','other',true),('${stranger}','other',true);
      create table storage.objects(bucket_id text,name text,created_at timestamptz,metadata jsonb);`);
    await db.exec(sql("202608160010_community_partner_verification_requests"));
    await db.exec(sql("20261214170000_community_partner_document_resubmission"));
    await db.exec(`insert into community_partner_verification_requests
      (id,partner_user_id,organization_name,organization_type,official_email,service_area,status,service_scope_status,review_notes,reviewed_at,updated_at)
      values ('${request}','${owner}','Demo','Nonprofit','demo@example.com','Local','rejected','rejected','Missing proof','${revision}','${revision}');
      set test.uid='${owner}'; set role anon;`);
    await expect(submit()).rejects.toThrow();
    await file(owner,"2026-10-01");
    await file(stranger,"2026-11-02");
    await expect(submit()).rejects.toThrow("New evidence required");
    await file(owner,"2026-11-03");
    await db.exec(`set test.uid='${stranger}'`);
    await expect(submit()).rejects.toThrow();
    await db.exec(`set test.uid='${owner}'`);
    await expect(submit("2026-10-01")).rejects.toThrow("Review state changed");
    expect((await submit()).rows).toEqual([{ok:true}]);
    await expect(submit()).rejects.toThrow("Review state changed");
    expect((await db.query("select status,service_scope_status,review_notes,reviewed_at,organization_name from community_partner_verification_requests")).rows)
      .toEqual([{status:"pending",service_scope_status:"pending",review_notes:null,reviewed_at:null,organization_name:"Demo"}]);
    await db.exec(`reset role; update community_partner_verification_requests set status='approved',updated_at='${revision}'; set role authenticated;`);
    await expect(submit()).rejects.toThrow("Review state changed");
  } finally { await db.close(); }
}, 30000);
