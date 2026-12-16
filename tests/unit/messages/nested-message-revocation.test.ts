// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("rechecks nested messages and attachments on the first read after support ends", async () => {
  const db = new PGlite();
  const mentor = randomUUID();
  const scholar = randomUUID();
  const withdrawn = randomUUID();
  const retained = randomUUID();
  const actAs = (id: string) => db.query("select set_config('test.actor', $1, false)", [id]);

  try {
    // Minimal schema for the shipped policies and revocation command.
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema private;
      create schema auth;
      create schema storage;
      create function auth.uid() returns uuid language sql stable as
        $$ select current_setting('test.actor')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create table support_relationships (
        id uuid primary key, scholar_id uuid, supporter_id uuid, supporter_email text,
        relationship text, status text, permissions jsonb, ended_at timestamptz, ended_by uuid, end_reason text
      );
      create table pbos_conversations (
        id uuid primary key, relationship_id uuid, scholar_id uuid, conversation_kind text,
        status text, created_by uuid, network_peer_a_id uuid, network_peer_b_id uuid, group_id uuid
      );
      create table pbos_conversation_participants (conversation_id uuid, user_id uuid, blocked_at timestamptz);
      create table pbos_messages (id uuid, conversation_id uuid, sender_id uuid, scholar_id uuid);
      create table pbos_message_attachments (conversation_id uuid, message_id uuid, uploader_id uuid, storage_path text);
      create table storage.objects (bucket_id text, name text);
      create table user_connections (user_id uuid, connected_user_id uuid);
      create table group_members (group_id uuid, profile_id uuid);
      create table application_support_requests (support_relationship_id uuid, scholar_id uuid);
      create policy "Authorized supporters view application support requests"
        on application_support_requests for select to authenticated using (false);
      -- The policy migration references this signature before the current helper replaces it.
      create function private.pbos_user_has_active_conversation_access(p_conversation_id uuid, p_user_id uuid)
        returns boolean language sql as $$ select false $$;
      alter table pbos_conversations enable row level security;
      alter table pbos_messages enable row level security;
      alter table pbos_message_attachments enable row level security;
      alter table storage.objects enable row level security;
      grant usage on schema auth, private, storage to authenticated;
      grant select on pbos_conversations, pbos_messages, pbos_message_attachments, storage.objects to authenticated;
    `);
    for (const migration of [
      "202608160047_messaging_rls_initplan_hardening.sql",
      "20261021032706_support_relationship_revocation_command.sql",
      "20261215001000_current_support_access.sql",
    ]) {
      await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
    }

    await db.query(`
      insert into support_relationships (id, scholar_id, supporter_id, relationship, status, permissions)
      values ($1, $2, $3, 'mentor', 'active', '["messaging"]'),
             ($4, $5, $3, 'mentor', 'active', '["messaging"]')
    `, [withdrawn, scholar, mentor, retained, randomUUID()]);
    await db.exec(`
      insert into pbos_conversations (id, relationship_id, scholar_id, conversation_kind, status)
        select gen_random_uuid(), id, scholar_id, 'support', 'ACTIVE' from support_relationships;
      insert into pbos_messages select gen_random_uuid(), id, scholar_id, scholar_id from pbos_conversations;
      insert into pbos_message_attachments
        select conversation_id, id, sender_id, conversation_id::text || '/example.pdf' from pbos_messages;
      insert into storage.objects select 'pbos-message-attachments', storage_path from pbos_message_attachments;
      set role authenticated;
      prepare inbox as
        select c.relationship_id,
          (select jsonb_agg(jsonb_build_object('message', m.id, 'path', a.storage_path))
             from pbos_messages m join pbos_message_attachments a on a.message_id = m.id
            where m.conversation_id = c.id) as items
        from pbos_conversations c order by c.relationship_id;
    `);
    type Conversation = { relationship_id: string; items: { message: string; path: string }[] };
    const inbox = async () => (await db.query<Conversation>("execute inbox")).rows;
    await actAs(mentor);
    const before = await inbox();
    expect(before).toHaveLength(2);
    for (const relationship_id of [withdrawn, retained]) {
      expect(before).toContainEqual({
        relationship_id, items: [{ message: expect.any(String), path: expect.stringMatching(/example\.pdf$/) }],
      });
    }
    const checkDirect = async (rows: typeof before) => {
      // A hidden parent alone must not mask readable child rows.
      const items = rows.flatMap(row => row.items);
      const messages = items.map(item => item.message).sort();
      const paths = items.map(item => item.path).sort();
      expect((await db.query("select id from pbos_messages order by id")).rows)
        .toEqual(messages.map(id => ({ id })));
      expect((await db.query("select storage_path from pbos_message_attachments order by storage_path")).rows)
        .toEqual(paths.map(storage_path => ({ storage_path })));
      expect((await db.query("select name from storage.objects order by name")).rows)
        .toEqual(paths.map(name => ({ name })));
    };
    await checkDirect(before);

    await actAs(scholar);
    await db.query("select * from public.revoke_support_relationship($1)", [withdrawn]);
    await actAs(mentor);
    const remaining = before.filter(row => row.relationship_id === retained);
    expect(await inbox()).toEqual(remaining);
    await checkDirect(remaining);
  } finally {
    await db.close();
  }
}, 30_000);
