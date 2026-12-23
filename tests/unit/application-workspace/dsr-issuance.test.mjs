// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { generateKeyPairSync, createHash } from "node:crypto";
import fs from "node:fs";
import { it, expect, vi } from "vitest";
import { GET, POST } from "@/app/api/record/seal/route";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  rpc: vi.fn(),
  send: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: mocks.auth }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ rpc: mocks.rpc }),
}));
vi.mock("@/lib/email/emailService", () => ({ sendPlaybookEmail: mocks.send }));
const origin = "https://example.invalid";
const id = (n) => "00000000-0000-4000-8000-00000000000" + n;
const owner = id(1),
  supervisor = id(2),
  email = "teacher@example.invalid";
const signin = (uid) =>
  mocks.auth.mockResolvedValue({
    user: { id: uid, email, email_confirmed_at: "today" },
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: () => ({
              data: { role: "scholar", onboarding_completed: true },
            }),
          }),
        }),
      }),
    },
  });
const post = (body) =>
  POST(
    new Request(origin + "/api/record/seal", {
      method: "POST",
      headers: {
        origin,
        "content-type":
          body instanceof URLSearchParams
            ? "application/x-www-form-urlencoded"
            : "application/json",
      },
      body: body instanceof URLSearchParams ? body : JSON.stringify(body),
    }),
  );
it("issues from a signed assignment, verifies a PDF, retires it on edit and refuses replay", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;create schema auth;
create table support_relationships(id uuid,scholar_id uuid,supporter_id uuid,supporter_email text,relationship text,status text,ended_at timestamptz);
create table coach_verification_requests(coach_user_id uuid,school text,official_school_email text,status text);
create table counselor_verification_requests(counselor_user_id uuid,school text,official_email text,status text);
create table educator_verification_requests(educator_user_id uuid,school text,official_edu_email text,status text);
create table auth.users(id uuid,email text,email_confirmed_at timestamptz);
create table profiles(id uuid primary key,full_name text,role text,profile_mode text,is_active boolean default true,onboarding_completed boolean default true);
create table student_activities(id uuid,student_id uuid,activity_name text,activity_type text,role_title text,organization text,total_hours numeric,description text,created_at timestamptz default now());
create table achievements(id uuid,record_id uuid,title text,category text,organization text,role text,start_date date,end_date date,description text,updated_at timestamptz,deleted_at timestamptz);
create table playbook_records(id uuid,profile_id uuid,status text,deleted_at timestamptz);
insert into profiles values ('${owner}','Sample Learner','scholar'),('${supervisor}','Coach','coach');
insert into auth.users values ('${supervisor}','${email}',now());
insert into student_activities values ('${id(3)}','${owner}','Tutoring','Service','Tutor','School',12,'Literacy');`);
    const migration = fs.readFileSync(
      "supabase/migrations/20261222100000_dsr_issuance.sql",
      "utf8",
    );
    await db.exec("begin;drop table public.student_activities;");
    await db.exec(migration);
    await db.exec(`insert into playbook_records values ('${id(5)}','${owner}','active',null);
    insert into achievements(id,record_id,title) values ('${id(6)}','${id(5)}','Award')`);
    expect(
      (await db.query("select kind from private.dsr_sources")).rows,
    ).toEqual([{ kind: "accomplishment" }]);
    await db.exec("rollback");
    await db.exec(migration);
    await db.exec(`insert into support_relationships values ('${id(4)}','${owner}','${supervisor}','${email}','coach','active',null);
insert into coach_verification_requests values ('${supervisor}','School','${email}','approved');`);
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','public.dsr_exchange(text,uuid,jsonb)','execute') as permitted",
        )
      ).rows[0].permitted,
    ).toBe(false);
    mocks.rpc.mockImplementation(async (_, args) => {
      const result = await db.query(
        "select public.dsr_exchange($1,$2,$3) as data",
        [args.op, args.actor, JSON.stringify(args.payload)],
      );
      return result.rows[0];
    });
    const pair = generateKeyPairSync("ed25519");
    vi.stubEnv(
      "DSR_SIGNING_PRIVATE_KEY",
      pair.privateKey.export({ type: "pkcs8", format: "pem" }),
    );
    vi.stubEnv(
      "DSR_SIGNING_PUBLIC_KEY",
      pair.publicKey.export({ type: "spki", format: "pem" }),
    );
    vi.stubEnv("DSR_ORIGIN", origin);
    vi.stubEnv("DSR_ENABLED", "true");
    vi.stubEnv("VERCEL", "");
    signin(owner);
    const list = async () =>
      (await (await post({ action: "list", owner })).json()).items[0];
    const match = {
      action: "match",
      owner,
      id: id(3),
      kind: "activity",
      email,
      organization: "School",
      signer: "Coach",
    };
    expect((await post({ ...match, organization: "Other" })).ok).toBe(false);
    expect(await (await post(match)).json()).toEqual({ matched: true });
    const item = await list();
    const invite = {
      action: "invite",
      owner,
      id: item.id,
      entry: item.entry,
      organization: "School",
      signer: "Coach",
      email,
      consent: true,
    };
    expect((await post({ ...invite, email: "wrong@example.invalid" })).ok).toBe(
      false,
    );
    expect(mocks.send).not.toHaveBeenCalled();
    mocks.send.mockResolvedValueOnce({ accepted: [] });
    const rejected = await post(invite);
    expect(rejected.status).toBe(503);
    expect(await rejected.text()).toMatch(/^Email could not be sent/);
    expect((await list()).status).toBe("ready");
    const cancelled = mocks.send.mock.calls[0][0].text.split("#invite=")[1];
    signin(supervisor);
    expect((await post({ action: "open", token: cancelled })).ok).toBe(false);
    signin(owner);
    mocks.send.mockResolvedValue({ accepted: [email] });
    expect(await (await post(invite)).json()).toEqual({ sent: true });
    expect((await list()).status).toBe("pending");
    expect((await post(invite)).ok).toBe(false);
    expect(mocks.send).toHaveBeenCalledTimes(2);
    const token = mocks.send.mock.calls[1][0].text.split("#invite=")[1];
    expect(token).not.toEqual(cancelled);
    const open = { action: "open", token };
    expect((await post(open)).ok).toBe(false);
    signin(supervisor);
    const view = await (await post(open)).json();
    const sign = {
      action: "decide",
      token,
      decision: "confirmed",
      signer: "Coach",
      digest: view.digest,
      confirm: true,
    };
    expect((await post({ ...sign, signer: "Other" })).ok).toBe(false);
    expect(await (await post(sign)).json()).toEqual({ recorded: true });
    expect((await post(sign)).ok).toBe(false);
    signin(owner);
    const signed = await list();
    expect(signed.status).toBe("verified");
    expect(signed.digest).toMatch(/^[a-f0-9]{64}$/);
    const seal = () =>
      post(
        new URLSearchParams({ action: "seal", owner, include: signed.digest }),
      );
    const pdf = await seal();
    expect(pdf.status).toBe(200);
    const bytes = Buffer.from(await pdf.arrayBuffer());
    expect(bytes.subarray(0, 5).toString()).toBe("%PDF-");
    const serial = (await db.query("select serial from private.dsr_register"))
      .rows[0].serial;
    const check = () =>
      GET(new Request(origin + "/api/record/seal?id=" + serial));
    const page = await (await check()).text();
    expect(page).toContain(createHash("sha256").update(bytes).digest("hex"));
    expect(page).not.toContain("Tutoring");
    await db.exec(
      "update student_activities set total_hours=13;update student_activities set total_hours=12",
    );
    expect((await check()).ok).toBe(false);
    expect((await seal()).ok).toBe(false);
    await db.exec(`update support_relationships set status='removed',ended_at=now();
    update profiles set role='high-school-counselor' where id='${supervisor}';
    insert into counselor_verification_requests values ('${supervisor}','School','${email}','approved');
    insert into support_relationships values ('${id(7)}','${owner}','${supervisor}','${email}','counselor','active',null);`);
    expect((await post(match)).ok).toBe(true);
    expect((await list()).status).toBe("ready");
    expect((await check()).ok).toBe(false);
  } finally {
    vi.unstubAllEnvs();
    await db.close();
  }
}, 30000);
