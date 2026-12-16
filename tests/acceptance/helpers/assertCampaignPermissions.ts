import { createHash, randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";

// Only the disposable stack receives fictional reviewer data. No policy is disabled.
// The credentialed service client is restricted to fixture setup, withdrawal and readback.
export async function assertCampaignPermissions(
  page: Page, db: SupabaseClient, admin: SupabaseClient, actor: string,
) {
  assertLocalSyntheticAuthTarget();
  const base = new URL(process.env.PLAYWRIGHT_BASE_URL!);
  expect(new URL(page.url()).origin).toBe(base.origin);
  const signedIn = (await db.auth.getUser()).data.user;
  expect(signedIn?.id).toBe(actor);
  expect(signedIn?.email).toMatch(/^pbos-verify-brand-partner-[0-9a-f-]+@example\.com$/);
  const route = "/api/brand-partners/campaigns";
  const table = "brand_partner_verification_requests";
  const request = (await admin.from(table).select("id,status,campaign_types,campaign_scope_approved,compliance_scope_approved")
    .eq("brand_user_id", actor).single().throwOnError()).data;
  expect(request).toMatchObject({status:"pending", campaign_scope_approved:false, compliance_scope_approved:false});
  const campaignType = "Synthetic workshop";
  const payload = { title:"Disposable workshop", campaignType };
  const drafts = "brand_campaign_drafts";
  async function read(allowed:boolean) {
    const api = await page.request.get(route);
    const rows = (await db.from(drafts).select("id,brand_user_id").throwOnError()).data;
    expect(api.status()).toBe(allowed ? 200 : 403);
    expect(api.headers()["cache-control"]).toContain("no-store");
    const body = await api.json();
    if (!allowed) {
      expect(Object.keys(body)).toEqual(["error"]);
      expect(rows).toEqual([]);
      return;
    }
    expect(rows.every(row=>row.brand_user_id===actor)).toBe(true);
    expect(body.campaigns.map((row:{id:string})=>row.id).sort()).toEqual(rows.map(row=>row.id).sort());
    return body.organization.id as string;
  }
  await read(false);
  expect((await page.request.post(route,{data:payload})).status()).toBe(403);

  // Use a separate, disposable fixture identity and a labeled placeholder image for
  // the local California registration constraints. This is never a real attestation.
  const reviewer = await admin.auth.admin.createUser({
    email:"campaign-fixture-"+randomUUID()+"@example.com", email_confirm:true,
    user_metadata:{synthetic:true},
  });
  if (reviewer.error) throw reviewer.error;
  const reviewerId = reviewer.data.user.id;
  const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/nwAAAABJRU5ErkJggg==","base64");
  const path = request.id+"/"+reviewerId+"/synthetic.png";
  const uploaded = await admin.storage.from("brand-registry-review-evidence").upload(path,image,{contentType:"image/png"});
  if (uploaded.error) throw uploaded.error;
  await admin.from("brand_registry_review_snapshots").insert({
    request_id:request.id,reviewer_id:reviewerId,storage_path:path,source_url:"https://example.invalid/fixture",
    file_sha256:createHash("sha256").update(image).digest("hex"),source_label:"Disposable synthetic fixture only",
  }).throwOnError();
  await admin.from("brand_partner_registry_reviews").insert({
    request_id:request.id,reviewer_id:reviewerId,
    result:{human_outcome:"alternative_verified",safety_reviewed:true,review_note:"Disposable test fixture only"},
  }).throwOnError();
  async function update(change:Record<string,unknown>) {
    await admin.from(table).update(change).eq("brand_user_id",actor).eq("id",request.id)
      .select("id").single().throwOnError();
  }
  const approved = {status:"approved", campaign_scope_approved:true, compliance_scope_approved:true};
  const stored = async () => (await admin.from(drafts).select("id").eq("brand_user_id",actor).order("id").throwOnError()).data;
  try {
    await update({...approved,campaign_types:[campaignType]});
    const partner = await read(true);
    expect(partner).toBeTruthy();
    const row = {brand_user_id:actor,partner_id:partner,verification_request_id:request.id,
      campaign_type:campaignType,title:"Disposable direct insert",status:"draft"};
    const write = async (allowed:boolean) => {
      const before = await stored();
      const api = await page.request.post(route,{data:payload});
      expect(api.status()).toBe(allowed?201:403);
      const saved = await db.from(drafts).insert(row).select("id");
      expect(saved.error?.code??null).toBe(allowed?null:"42501");
      const after = await stored();
      if (allowed) {
        expect(after).toHaveLength(before.length+2);
        expect(after).toEqual(expect.arrayContaining([{id:(await api.json()).campaign.id},{id:saved.data?.[0].id}]));
      } else expect(after).toEqual(before);
      await read(allowed);
    };
    await write(true);
    // Hold approvals and the returning session fixed. Only vary the active mode.
    const original = (await admin.from("profiles").select("profile_mode")
      .eq("id",actor).single().throwOnError()).data.profile_mode;
    const setMode = async (profile_mode: string | null) => {
      const result = await admin.from("profiles").update({profile_mode})
        .eq("id",actor).select("profile_mode").single().throwOnError();
      expect(result.data.profile_mode).toBe(profile_mode);
    };
    try {
      for (const mode of [...Object.keys(PLAYBOOK_ROLES), "brand_partner", " BRand-Partner "]) {
        if (mode === "brand-partner") continue;
        await setMode(mode);
        await write(false);
        console.log("[campaign-mode] denied read and write", JSON.stringify(mode));
      }
    } finally {
      await setMode(original);
    }
    await write(true);
    console.log("[campaign-mode] restored read and write");
    const before = await stored();
    expect((await page.request.post(route,{data:{...payload,partnerId:randomUUID()}})).status()).toBe(400);
    expect((await db.from(drafts).insert({...row,brand_user_id:reviewerId})).error?.code).toBe("42501");
    expect(await stored()).toEqual(before);
    for (const change of [{campaign_scope_approved:false},{compliance_scope_approved:false},{status:"pending"}]) {
      await update(change);
      await write(false);
      await update(approved);
      await write(true);
    }
  } finally {
    await update({status:"pending",campaign_scope_approved:false,compliance_scope_approved:false,campaign_types:request.campaign_types});
  }
  await read(false);
  // Retained evidence and synthetic identities disappear with the entire local stack.
}
