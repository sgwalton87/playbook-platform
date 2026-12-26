// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { generateKeyPairSync } from "node:crypto";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { POST } from "@/app/api/record/seal/route";
import { schema, connectSupervisor, origin, id, owner, supervisor, email } from "./dsr-fixture.mjs";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(), rpc: vi.fn(), send: vi.fn(), render: vi.fn(),
}));
vi.mock("@/lib/supabase/server", () => ({ requireUser: mocks.auth }));
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/email/emailService", () => ({ sendPlaybookEmail: mocks.send }));
vi.mock("@/lib/scholar/sealedRecordPdf", () => ({ sealedRecordPdf: mocks.render }));

const db = new PGlite();
const match = { action: "match", owner, id: id(3), kind: "activity", signer: "Coach",
  email, organization: "School" };
const list = { action: "list", owner };
const post = body => POST(new Request(origin + "/api/record/seal", {
  method: "POST", headers: body instanceof URLSearchParams ? { origin } : { origin, "content-type": "application/json" },
  body: body instanceof URLSearchParams ? body : JSON.stringify(body),
}));
const change = role => db.query("update profiles set role=$1 where id=$2", [role, owner]);
let afterExchange;

function signIn(uid) {
  mocks.auth.mockResolvedValue({
    user: { id: uid, email, email_confirmed_at: "today" },
    supabase: { from: () => ({
      select: fields => ({ eq: (_, actor) => ({
        maybeSingle: async () => ({
          data: (await db.query("select " + fields + " from profiles where id=$1", [actor])).rows[0],
        }),
      }) }),
    }) },
  });
}

beforeAll(async () => {
  await db.exec(await schema(db));
  await connectSupervisor(db);
  mocks.rpc.mockImplementation(async (_, { op, actor, payload }) => {
    const result = await db.query("select public.dsr_exchange($1,$2,$3) as data",
      [op, actor, JSON.stringify(payload)]);
    if (op === afterExchange) await change("transition-youth");
    return result.rows[0];
  });
  const keys = generateKeyPairSync("ed25519");
  vi.stubEnv("DSR_SIGNING_PRIVATE_KEY", keys.privateKey.export({ type: "pkcs8", format: "pem" }));
  vi.stubEnv("DSR_SIGNING_PUBLIC_KEY", keys.publicKey.export({ type: "spki", format: "pem" }));
  vi.stubEnv("DSR_ORIGIN", origin);
  vi.stubEnv("DSR_ENABLED", "true");
  vi.stubEnv("VERCEL", "");
  mocks.send.mockResolvedValue({ accepted: [email] });
}, 30000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.close();
});

async function isolated(run) {
  signIn(owner);
  afterExchange = undefined;
  vi.clearAllMocks();
  await db.exec("begin");
  try { await run(); }
  finally { await db.exec("rollback"); }
}

const learnerRoles = ["scholar", "scholar-athlete", "transition-youth"];
const excluded = [...Object.keys(PLAYBOOK_ROLES).filter(role => !learnerRoles.includes(role)), "founder", "admin"];
for (const role of excluded) {
  it(role + " cannot act as learner for matching, listing, invitations or sealing", () => isolated(async () => {
    await change(role);
    if (role === "founder" || role === "admin") {
      await db.query("update profiles set profile_mode='scholar' where id=$1", [owner]);
    }
    for (const body of [match, list, { ...match, action: "invite", consent: true },
      new URLSearchParams({ owner, action: "seal" })]) {
      expect((await post(body)).status).toBe(403);
    }
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  }));
}

for (const action of ["match", "list", "invite", "seal"]) {
  it(action + " blocks an inactive owner before privileged access", () => isolated(async () => {
    await db.query("update profiles set is_active=false where id=$1", [owner]);
    const response = await post(action === "seal" ? new URLSearchParams({ owner, action }) : { ...match, action });
    expect([response.status, mocks.rpc.mock.calls.length]).toEqual([403, 0]);
  }));
}
it("withholds private unassigned entries on pathway change", () => isolated(async () => {
  afterExchange = "unassigned";
  const response = await post(list);
  expect(response.status).toBe(403);
  expect(await response.text()).not.toContain("Tutoring");
}));

async function invitation() {
  expect((await post(match)).status).toBe(200);
  const item = (await (await post(list)).json()).items[0];
  return { ...match, action: "invite", id: item.id, entry: item.entry, consent: true };
}

for (const op of ["list", "invite"]) {
  it("stops mail after a change during " + op, () => isolated(async () => {
    const body = await invitation();
    afterExchange = op;
    const response = await post(body);
    expect([response.status, mocks.send.mock.calls.length]).toEqual([403, 0]);
    const rows = (await db.query("select cancelled from private.dsr_reviews")).rows;
    expect(rows).toEqual(op === "invite" ? [{ cancelled: true }] : []);
  }));
}

for (const stage of ["render", "lookup", ...learnerRoles]) {
  it("checks the owner's pathway through issuance and delivery · " + stage, () => isolated(async () => {
    const stable = learnerRoles.includes(stage);
    if (stable) await change(stage);
    expect((await post(await invitation())).status).toBe(200);
    const token = mocks.send.mock.calls[0][0].text.split("#invite=")[1];
    signIn(supervisor);
    const { digest } = await (await post({ action: "open", token })).json();
    expect((await post({ action: "decide", token, digest, signer: "Coach",
      decision: "confirmed", confirm: true })).status).toBe(200);
    signIn(owner);
    afterExchange = stage;
    mocks.render.mockImplementation(async () => {
      if (stage === "render") await change("scholar-athlete");
      return new Uint8Array([1, 2, 3]);
    });
    const result = await post(new URLSearchParams({ owner, action: "seal", include: digest }));
    expect(mocks.render).toHaveBeenCalledOnce();
    expect(result.status).toBe(stable ? 200 : 403);
    expect(result.headers.has("content-disposition")).toBe(stable);
    expect((await db.query("select serial from private.dsr_register")).rows)
      .toHaveLength(stage === "render" ? 0 : 1);
  }));
}
