import { assertCampaignPermissions } from "./assertCampaignPermissions";
import { randomUUID } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { expect, type Page } from "@playwright/test";
import type { PlaybookRole } from "@/lib/roles/registry";
import { assertLocalSyntheticAuthTarget } from "./assertLocalSyntheticAuthTarget.mjs";

// Independent expectations. The implementation's learner list is deliberately not the oracle.
const owners = new Set(["scholar", "scholar-athlete", "transition-youth"]);

export async function assertRecordPermissions(page: Page, admin: SupabaseClient, role: PlaybookRole, actor: string) {
  assertLocalSyntheticAuthTarget();
  const app = process.env.PLAYWRIGHT_BASE_URL!;
  expect(new URL(page.url()).origin).toBe(new URL(app).origin);
  const db = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => page.context().cookies(app), setAll: () => {} },
  });
  const { data: { user } } = await db.auth.getUser();
  expect(user?.id).toBe(actor);
  // Fixture setup and final readback use admin. Every permission assertion uses the returned session.
  const other = await admin.auth.admin.createUser({
    email: `pbos-parity-${randomUUID()}@example.com`, email_confirm: true,
    user_metadata: { role: "scholar", profile_mode: "scholar", synthetic: true },
  });
  if (other.error) throw other.error;
  const peer = other.data.user.id;
  const headers = { "x-record-owner": actor };
  const route = "/api/record/summary";
  const allowed = owners.has(role);

  async function fixture(owner: string) {
    const existing = await admin.from("playbook_records").select("id")
      .eq("profile_id", owner).eq("status", "active").is("deleted_at", null).maybeSingle();
    if (existing.error) throw existing.error;
    const row = existing.data ?? (await admin.from("playbook_records").insert({ profile_id: owner })
      .select("id").single().throwOnError()).data;
    const achievement = await admin.from("achievements").insert({ record_id: row.id, title: "Permission rehearsal" })
      .select("id").single().throwOnError();
    return { id: row.id as string, achievement: achievement.data.id as string };
  }

  try {
    await admin.from("profiles").upsert({ id: peer, role: "scholar", profile_mode: "scholar",
      onboarding_completed: true }, { onConflict: "id" }).throwOnError();
    const own = await fixture(actor);
    const foreign = await fixture(peer);

    async function compareReads(canRead: boolean) {
      const expected = canRead ? [own.id] : [];
      const direct = await db.from("playbook_records").select("id").in("id", [own.id, foreign.id]).throwOnError();
      expect(direct.data.map(row => row.id)).toEqual(expected);
      const response = await page.request.get(route, { headers });
      expect(response.status()).toBe(canRead ? 200 : 403);
      expect(response.headers()["cache-control"]).toContain("no-store");
      const record = (await response.json()).record;
      expect(record ? [record.id] : []).toEqual(expected);
      const children = await db.from("achievements").select("id")
        .in("id", [own.achievement, foreign.achievement]).throwOnError();
      expect(children.data.map(row => row.id)).toEqual(canRead ? [own.achievement] : []);
      const api = await page.request.get("/api/record/achievements", { headers });
      expect(api.status()).toBe(canRead ? 200 : 403);
      const items = (await api.json()).items ?? [];
      expect(items.some((item: {sourceId: string}) => item.sourceId === own.achievement)).toBe(canRead);
      expect(JSON.stringify(items)).not.toContain(foreign.achievement);
      const download = await page.request.get("/api/record/learning", { headers });
      expect(download.status()).toBe(canRead ? 200 : 403);
      expect(download.headers()["cache-control"]).toContain("no-store");
    }

    async function compareWrites(target: string, canWrite: boolean) {
      const stored = async () => (await admin.from("playbook_records").select("summary,updated_at")
        .eq("id", target).single().throwOnError()).data;
      const before = await stored();
      const change = { id: target, requestId: randomUUID(), revision: before.updated_at, consent: true, summary: "Rehearsal " + randomUUID() };
      const direct = () => db.rpc("correct_record_summary", { target, request_key: change.requestId,
        proposed: change.summary, revision: change.revision, consent: change.consent });
      const api = await page.request.post(route, { headers, data: change });
      expect(api.status()).toBe(canWrite ? 200 : 403);
      const saved = await stored();
      if (canWrite) expect(saved.summary).toBe(change.summary);
      else expect(saved).toEqual(before);
      // An authorized replay must return the existing receipt, without a new write.
      const result = await direct();
      expect(result.error?.code ?? null).toBe(canWrite ? null : "42501");
      expect(result.data).toBe(canWrite ? target : null);
      expect(await stored()).toEqual(saved);
      const bypass = await db.from("playbook_records").update({ summary: "Unreviewed" }).eq("id", target).select("id");
      if (bypass.error) expect(bypass.error.code).toBe("42501");
      else expect(bypass.data).toEqual([]);
      expect(await stored()).toEqual(saved);
    }

    await compareReads(allowed);
    await compareWrites(own.id, allowed);
    await compareWrites(foreign.id, false);
    expect((await page.request.get(route, { headers: { "x-record-owner": peer } })).status()).toBe(403);
    if (allowed) {
      // Withdraw learner authority on this disposable account only, without a new login.
      await admin.from("profiles").update({ onboarding_completed: false }).eq("id", actor).throwOnError();
      try {
        await compareReads(false);
        await compareWrites(own.id, false);
      } finally {
        await admin.from("profiles").update({ onboarding_completed: true }).eq("id", actor).throwOnError();
      }
      await compareReads(true);
    }
    console.log(`[record-parity] ${role}: owner ${allowed ? "allowed, revoked and restored" : "denied"}, unrelated denied`);
  } finally {
    const cleanup = await admin.auth.admin.deleteUser(peer);
    if (cleanup.error) throw cleanup.error;
  }
  if (role === "brand-partner") {
    await assertCampaignPermissions(page, db, admin, actor);
    console.log("[campaign-parity] Verified disposable partner reads, writes, withdrawal and restoration");
  }
}
