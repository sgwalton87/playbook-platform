// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { prepareEdit, type PendingEdit } from "@/lib/onboarding/profileCommand";
import { hydrateProfileFromOnboarding, reconcileProfileSave } from "@/lib/onboarding/profileHydration";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabaseClient", () => ({ supabase: { rpc } }));

type Profile = {
  editor_revision: string | null;
  highlight_reel_url: string | null;
  onboarding_data: Record<string, unknown>;
};

it("keeps a private highlight cleared across stale edits, lost responses and access loss", async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const link = "https://example.invalid/highlight";
  const reload = async () => {
    const { rows } = await db.query<Profile>(
      "select editor_revision, highlight_reel_url, onboarding_data from profiles where id = $1", [owner],
    );
    return hydrateProfileFromOnboarding(rows[0]);
  };
  const edit = (profile: Profile, url: string | null, previous: PendingEdit | null = null) => {
    const updates = { highlight_reel_url: url };
    return prepareEdit(previous, owner, profile.editor_revision, "advanced", {
      ...updates, onboarding_data: reconcileProfileSave(profile.onboarding_data, updates),
    });
  };

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema private;
      create schema auth;
      grant usage on schema auth, private to authenticated;
      create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
      create table profiles (
        id uuid primary key, role text, profile_mode text, highlight_reel_url text, onboarding_data jsonb
      );
      insert into profiles (id, role, onboarding_data) values ('${owner}', 'scholar-athlete', '{"interests":["art"]}');
      alter table profiles enable row level security;
      create policy own_profile on profiles to authenticated using (id = auth.uid());
      grant select, update(highlight_reel_url, onboarding_data) on profiles to authenticated;
    `);
    for (const migration of ["20261214230000_confirm_profile_changes", "20261216001100_advanced_profile_role_resolution"]) {
      await db.exec(readFileSync(`supabase/migrations/${migration}.sql`, "utf8"));
    }
    await db.exec("set role authenticated");

    // Both editors read before either writes. Drop the first response only after commit.
    let loseResponse = true;
    const denied: unknown[] = [];
    rpc.mockImplementation(async (name: string, args: Record<string, unknown>) => {
      if (name !== "confirm_profile_changes") throw new Error("Unexpected RPC");
      try {
        const { rows } = await db.query<{ receipt: { saved: boolean; revision: string } }>(
          "select public.confirm_profile_changes($1,$2,$3,$4,$5,$6) as receipt",
          [args.owner_id, args.expected_revision, args.retry_key, args.editor, args.patch, args.consent],
        );
        if (loseResponse) {
          loseResponse = false;
          throw new Error("Lost response");
        }
        return { data: rows[0].receipt, error: null };
      } catch (error) {
        if (error instanceof Error && "code" in error) {
          denied.push(error.code);
          return { data: null, error };
        }
        throw error;
      }
    });

    const first = await reload();
    const second = await reload();
    const save = edit(first, link);
    const stale = edit(second, null);
    expect((await save.submit()).error?.message).toMatch(/retry the same changes to confirm/i);
    const persisted = await reload();
    expect(persisted.highlight_reel_url).toBe(link);
    expect(persisted.editor_revision).toBeTruthy();
    const retry = edit(first, link, save.pending);
    expect(retry.pending.key).toBe(save.pending.key);
    expect((await retry.submit()).data).toEqual({ revision: persisted.editor_revision });

    expect((await stale.submit()).error?.message).toMatch(/updated elsewhere/i);
    expect(await reload()).toEqual(persisted);
    const clear = edit(await reload(), null, stale.pending);
    expect(clear.pending.key).not.toBe(stale.pending.key);
    const cleared = await clear.submit();
    expect(cleared.data?.revision).toBeTruthy();
    expect(cleared.data?.revision).not.toBe(persisted.editor_revision);
    expect((await retry.submit()).error?.message).toMatch(/updated elsewhere/i);
    const final = await reload();
    expect(final).toEqual({
      editor_revision: cleared.data?.revision,
      highlight_reel_url: null,
      onboarding_data: { interests: ["art"], highlight_link: null },
    });

    await db.exec("reset role; update profiles set profile_mode = 'mentor'; set role authenticated");
    const restricted = await reload();
    expect((await clear.submit()).data).toBeNull();
    expect((await edit(restricted, link).submit()).data).toBeNull();
    expect(await reload()).toEqual(restricted);
    expect(denied.slice(-2)).toEqual(["42501", "42501"]);
    const receipts = await db.query<{ request_id: string }>("select request_id from private.profile_edit_receipts");
    expect(receipts.rows.map(row => row.request_id).sort()).toEqual([save.pending.key, clear.pending.key].sort());
  } finally {
    await db.close();
  }
}, 30_000);
