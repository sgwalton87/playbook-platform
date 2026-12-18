import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import type { PlaybookRole } from "@/lib/roles/registry";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";

// The catalog is available to returning users. Saving work and the private
// Scholar Record download separately require a current onboarded learner.
export async function assertLearningSources(page: Page, admin: SupabaseClient, role: PlaybookRole, actor: string) {
  assertLocalSyntheticAuthTarget();
  const app = process.env.PLAYWRIGHT_BASE_URL!;
  expect(new URL(page.url()).origin).toBe(new URL(app).origin);
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => page.context().cookies(app), setAll: () => {} },
  });
  expect((await db.auth.getUser()).data.user?.id).toBe(actor);
  const allowed = ["scholar", "scholar-athlete", "transition-youth"].includes(role);
  const slug = "rehearsal-" + randomUUID();
  const moduleKey = "one";
  const detail = "/api/learning/courses/" + slug;
  const download = "/api/record/learning";
  const other = await admin.auth.admin.createUser({
    email: slug + "@example.com", email_confirm: true,
    user_metadata: { role: "scholar", profile_mode: "scholar", synthetic: true },
  });
  if (other.error) throw other.error;
  const peer = other.data.user.id;
  const tables = ["ag_progress", "learning_credentials", "achievement_badges"] as const;
  const ids = () => ({ ag_progress:randomUUID(), learning_credentials:randomUUID(), achievement_badges:randomUUID() });
  const own = ids(), foreign = ids();

  // Only the setup, authority changes, integrity readback and cleanup use admin.
  async function seed(user_id: string, rows: ReturnType<typeof ids>) {
    await admin.from("ag_progress").insert({id:rows.ag_progress, user_id, subject:slug, subject_name:"Private subject",
      years_required:2, years_completed:0, current_course:"Excluded course note"}).throwOnError();
    await admin.from("learning_credentials").insert({id:rows.learning_credentials, user_id, course_slug:slug,
      credential_name:"Practice certificate", evidence:{note:"Excluded credential note"}}).throwOnError();
    await admin.from("achievement_badges").insert({id:rows.achievement_badges, user_id, badge_key:slug,
      badge_name:"Practice badge", description:"Excluded badge note", source_type:"course", source_id:slug}).throwOnError();
  }

  async function checkReads(learner: boolean) {
    for (const table of tables) {
      const rows = await db.from(table).select("id").in("id", [own[table],foreign[table]]).throwOnError();
      expect(rows.data).toEqual([{id:own[table]}]);
    }
    for (const url of ["/api/learning/courses", detail]) {
      const result = await page.request.get(url);
      expect(result.status()).toBe(200);
      expect(result.headers()["cache-control"]).toContain("no-store");
      const data = await result.json();
      const course = url === detail ? data : data.courses.find((row:{slug:string})=>row.slug===slug);
      expect(course.credential).toMatchObject({
        id:own.learning_credentials, standing:"active", standing_version:0, standing_since:expect.any(String),
      });
      expect(course.credential).not.toHaveProperty("evidence");
      expect(JSON.stringify(data)).not.toContain(foreign.learning_credentials);
    }
    const result = await page.request.get(download,{headers:{"x-record-owner":actor}});
    expect(result.status()).toBe(learner ? 200 : 403);
    expect(result.headers()["cache-control"]).toContain("no-store");
    const data = await result.json();
    const text = JSON.stringify(data);
    for (const table of tables) expect(text).not.toContain(foreign[table]);
    expect(text).not.toContain("Excluded");
    if (!learner) {
      expect(result.headers()["content-disposition"]).toBeUndefined();
      for (const table of tables) expect(text).not.toContain(own[table]);
      return;
    }
    expect(data.requirements).toContainEqual({sourceId:own.ag_progress, subject:slug, yearsCompleted:0, yearsRequired:2});
    expect(data.credentials).toContainEqual({
      sourceId:own.learning_credentials, name:"Practice certificate", issuedAt:expect.any(String),
      standing:"active", standingVersion:0, standingSince:expect.any(String),
    });
    expect(data.badges).toContainEqual({sourceId:own.achievement_badges, name:"Practice badge"});
  }

  async function checkSaves(learner: boolean) {
    const stored = async () => (await admin.from("learning_module_responses").select("user_id,activity_response,updated_at")
      .eq("course_slug",slug).throwOnError()).data;
    const before = await stored();
    const activityResponse = {answer:randomUUID()};
    const api = await page.request.post(detail, {data:{action:"save-work", moduleKey, activityResponse}});
    expect(api.status()).toBe(learner ? 200 : 403);
    expect(api.headers()["cache-control"]).toContain("no-store");
    if (learner) expect(await stored()).toEqual([{user_id:actor, activity_response:activityResponse, updated_at:expect.any(String)}]);
    else expect(await stored()).toEqual(before);
    const payload = {answer:randomUUID()};
    const direct = await db.rpc("submit_learning_module_work", {
      requested_course_slug:slug, requested_module_key:moduleKey, activity_payload:payload,
    });
    expect(direct.error?.code ?? null).toBe(learner ? null : "42501");
    if (learner) expect(await stored()).toEqual([{user_id:actor, activity_response:payload, updated_at:expect.any(String)}]);
    else expect(await stored()).toEqual(before);
  }

  try {
    await admin.from("profiles").upsert({id:peer,role:"scholar",profile_mode:"scholar",onboarding_completed:true}).throwOnError();
    await admin.from("learning_courses").insert({slug,title:"Rehearsal",description:"Synthetic only",pillar:"Test",
      certificate_name:"Practice certificate"}).throwOnError();
    await admin.from("learning_modules").insert({course_slug:slug,module_key:moduleKey,position:1,title:"Check",
      summary:"Practice",content:"Practice"}).throwOnError();
    await seed(actor,own);
    await seed(peer,foreign);
    await checkReads(allowed);
    await checkSaves(allowed);
    expect((await page.request.get(download,{headers:{"x-record-owner":peer}})).status()).toBe(403);
    for (const table of tables) {
      const patch = table === "ag_progress" ? {years_completed:9} :
        table === "learning_credentials" ? {credential_name:"Invalid"} : {badge_name:"Invalid"};
      const targets = table === "ag_progress" ? [foreign[table]] : [foreign[table],own[table]];
      const attempt = await db.from(table).update(patch).in("id",targets).select("id");
      if (attempt.error) expect(attempt.error.code).toBe("42501");
      else expect(attempt.data).toEqual([]);
      const persisted = await admin.from(table).select("*").in("id",targets).throwOnError();
      expect(persisted.data).toHaveLength(targets.length);
      for (const row of persisted.data) expect(row).not.toMatchObject(patch);
    }
    if (allowed) {
      await admin.from("profiles").update({onboarding_completed:false}).eq("id",actor).throwOnError();
      try {
        await checkReads(false);
        await checkSaves(false);
      } finally {
        await admin.from("profiles").update({onboarding_completed:true}).eq("id",actor).throwOnError();
      }
      await checkReads(true);
    }
    console.log("[learning-sources] " + role + " passed");
  } finally {
    try {
      await admin.from("learning_courses").delete().eq("slug",slug).throwOnError();
      await admin.from("ag_progress").delete().in("id",[own.ag_progress,foreign.ag_progress]).throwOnError();
      await admin.from("achievement_badges").delete().in("id",[own.achievement_badges,foreign.achievement_badges]).throwOnError();
    } finally {
      const cleanup=await admin.auth.admin.deleteUser(peer);
      if (cleanup.error) throw cleanup.error;
    }
  }
}
