// @vitest-environment node
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { pageEnd, readableStories } from "@/lib/feed/audience";

const key = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const [author, reader, moderator, story, draft] = [1,2,3,4,5].map(key);

it("uses the real Feed pager through hide, restore and session expiry on both surfaces", async () => {
  const db = new PGlite();
  try {
    // Synthetic identities only. Exercise the checked-in moderator predicate, policies,
    // pagination and moderation functions as ordinary callers.
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth; create schema private;
      grant usage on schema auth, private to authenticated;
      create function auth.jwt() returns jsonb language sql stable as
        $$ select current_setting('request.jwt.claims', true)::jsonb $$;
      create function auth.uid() returns uuid language sql stable as
        $$ select (auth.jwt()->>'sub')::uuid $$;
      create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
      create table public.user_blocks(blocker_id uuid,blocked_user_id uuid);
      create table public.profiles(id uuid primary key,role text);
      create table public.feed_posts(id uuid primary key,user_id uuid,visibility text,created_at timestamptz);
      create table public.moderation_reports(id uuid primary key,target_type text,target_id text,
        status text,resolution_note text,reviewed_by uuid,reviewed_at timestamptz);
      create table public.moderation_actions(report_id uuid,moderator_id uuid,action_type text,
        target_type text,target_id text,note text);
      alter table public.feed_posts enable row level security;
      grant select on public.feed_posts to anon, authenticated;
    `);
    for (const name of [
      "202608160021_moderation_admin_authority",
      "202608170093_feed_infinite_scroll",
      "202608170094_feed_moderation_authority",
      "202608180106_moderation_rls_helper_execution_repair",
      "20261217015500_private_feed_session_revocation",
    ]) await db.exec(readFileSync("supabase/migrations/" + name + ".sql","utf8"));
    // Load only the relevant SQL from mixed messaging, storage and baseline migrations.
    const sql = name => readFileSync("supabase/migrations/" + name + ".sql","utf8");
    const blocks = sql("202608180100_messaging_block_user_authority")
      .match(/create or replace function private[.]user_block_exists[(][^]*?[$][$];/);
    const insert = sql("202608170087_feed_create_post_authority")
      .match(/create policy feed_posts_insert_owner[^]*?grant insert on public.feed_posts to authenticated;/);
    if (!blocks || !insert) throw new Error("Feed policy source changed");
    await db.exec(blocks[0]);
    await db.exec(insert[0]);
    await db.exec(sql("20261216214000_feed_withdrawal").split("-- Private objects")[0]);
    await db.exec(`
      insert into profiles values ('${author}','scholar'),('${reader}','mentor'),('${moderator}','admin');
      insert into auth.sessions select id,id,null from profiles;
      insert into feed_posts(id,user_id,visibility,created_at) values
        ('${draft}','${author}','private',now()), ('${story}','${author}','public',now());
      set role authenticated;
    `);
    const signIn = id => db.query("select set_config('request.jwt.claims',$1,false)",
      [JSON.stringify({sub:id,session_id:id})]);
    const fetchPage = async (limit=20, cursor=null) => (await db.query(
      "select id,user_id,visibility,moderation_state,created_at::text from get_feed_page($1,$2,$3)",
      [cursor?.createdAt ?? null,cursor?.id ?? null,limit])).rows;
    const ids = (rows,owner) => readableStories(rows,owner).map(row=>row.id);
    const moderate = action => db.query("select id from moderate_feed_post($1,$2)",[story,action]);
    // Read as the same unrelated account under every stored role. Role changes
    // must never transfer ownership or confer moderation after demotion.
    const roles = [...Object.keys(PLAYBOOK_ROLES), "founder", "admin"];
    expect(new Set(roles).size).toBe(17);
    await signIn(reader);
    for (const role of [...roles, "unknown", null]) {
      await db.exec("reset role");
      await db.query("update profiles set role=$1 where id=$2", [role,reader]);
      await db.exec("set role authenticated");
      expect((await fetchPage()).map(r=>r.id), String(role)).toEqual([story]);
      const direct = await db.query("select id from feed_posts order by id");
      expect(direct.rows, String(role)).toEqual([{id:story}]);
      await expect(db.query("insert into feed_posts(id,user_id,visibility) values ($1,$2,'public')",
        [key(20),author])).rejects.toMatchObject({code:"42501"});
      for (const pair of [[author,reader],[reader,author]]) {
        await db.exec("reset role");
        await db.query("insert into user_blocks values ($1,$2)",pair);
        await db.exec("set role authenticated");
        expect(await fetchPage(),String(role)).toEqual([]);
        expect((await db.query("select id from feed_posts")).rows).toEqual([]);
        await db.exec("reset role; truncate user_blocks; set role authenticated");
        expect((await fetchPage()).map(r=>r.id)).toEqual([story]);
      }
      if (role === "admin" || role === "founder") {
        await moderate("hide_content");
        expect(await fetchPage()).toEqual([]);
        await moderate("restore_content");
      } else {
        await expect(moderate("hide_content")).rejects.toMatchObject({code:"42501"});
        expect((await fetchPage()).map(r=>r.id)).toEqual([story]);
      }
    }
    await db.exec("reset role");
    expect((await db.query("select count(*)::int n from moderation_actions")).rows).toEqual([{n:4}]);
    await db.query("update profiles set role='mentor' where id=$1",[reader]);
    await db.exec("set role authenticated");
    await signIn(author);
    const first = await fetchPage(1);
    expect(ids(first,author)).toEqual([draft]);
    expect(ids(first)).toEqual([]);
    expect(ids(await fetchPage(1,pageEnd(first)))).toEqual([story]);
    await signIn(reader);
    expect((await fetchPage()).map(row=>row.id)).toEqual([story]);
    await expect(moderate("hide_content")).rejects.toMatchObject({code:"42501"});
    await signIn(moderator);
    await moderate("hide_content");
    await signIn(reader);
    expect(await fetchPage()).toEqual([]);
    await signIn(author);
    const ownerRows=await fetchPage();
    expect(ownerRows.map(row=>row.id)).toEqual([draft,story]);
    expect(ids(ownerRows)).toEqual([]);
    expect(ids(ownerRows,author)).toEqual([draft]);
    await signIn(moderator);
    await moderate("restore_content");
    await db.exec("reset role");
    expect((await db.query("select count(*)::int as n from moderation_actions")).rows).toEqual([{n:6}]);
    await db.query("update auth.sessions set not_after=now() where user_id=$1",[author]);
    await db.exec("set role authenticated");
    await signIn(author);
    expect((await fetchPage()).map(row=>row.id)).toEqual([story]);
    await db.exec("reset role; set role anon");
    expect((await fetchPage()).map(row=>row.id)).toEqual([story]);
  } finally { await db.close(); }
}, 30000);
