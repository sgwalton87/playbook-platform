// Disposable Supabase only. Never log identities, object names, keys or signed URLs.
import { createClient } from "@supabase/supabase-js";
import { randomBytes, randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { assertLocalSyntheticAuthTarget } from "../../tests/acceptance/helpers/assertLocalSyntheticAuthTarget.mjs";

assertLocalSyntheticAuthTarget();
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const options = {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: (input, init) => fetch(input, { ...init, redirect: "error" }) },
};
const admin = createClient(url, process.env.SUPABASE_SERVICE_ROLE_KEY, options);
const session = () => createClient(url, key, options);
const bucket = "community-verification-evidence";
const listing = "get_own_community_verification_documents";
const users = [];
const paths = [];
const storage = client => client.storage.from(bucket);
function checked(result, operation) {
  if (result.error) throw new Error(operation + " failed: " + (result.error.code ?? result.error.statusCode ?? "unknown"));
  return result.data;
}
try {
  for (let i = 0; i < 2; i++) {
    const email = `qa-${randomUUID()}@example.invalid`;
    const password = randomBytes(24).toString("hex") + "Aa1!";
    const metadata = { role: "other", profile_mode: "other", synthetic: true };
    const { user } = checked(await admin.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: metadata,
    }), "create fixture");
    const { id } = user;
    users.push(id);
    checked(await admin.from("profiles").upsert({
      id, role: "other", profile_mode: "other", requested_role: "other",
      verification_status: "email_confirmed", onboarding_completed: false,
    }), "prepare community profile");
    const client = session();
    const login = checked(await client.auth.signInWithPassword({ email, password }), "login");
    assert.ok(login.session && login.user.id === id);
    const path = id + "/proof.pdf";
    const bytes = Buffer.from("%PDF-1.4\n% disposable sample " + i + "\n%%EOF");
    checked(await storage(client).upload(path, bytes, { contentType: "application/pdf" }), "owner upload");
    paths.push({ client, path, bytes });
  }
  assert.ok(users[0] !== users[1]);
  const anon = await session().rpc(listing);
  assert.ok(anon.error?.code === "42501" && anon.data === null, "expected anonymous privilege denial");
  console.log("PASS anonymous listing denied (42501)");
  for (const { client, path, bytes } of paths) {
    const own = checked(await client.rpc(listing), "owner RPC");
    assert.ok(own.length === 1 && own[0].name === path, "listing did not exactly match own object");
    const file = checked(await storage(client).download(path), "owner download");
    assert.ok(bytes.equals(Buffer.from(await file.arrayBuffer())), "owner bytes differ");
    const peer = paths.find(entry => entry.path !== path);
    const denied = await storage(client).download(peer.path);
    assert.ok(!denied.data && ["400", "403", "404"].includes(String(denied.error?.statusCode ?? denied.error?.status)),
      "peer read did not return a storage denial");
    const other = checked(await storage(client).list(peer.path.split("/")[0]), "peer list");
    assert.equal(other.length, 0);
  }
  console.log("PASS two distinct logins, two uploads, owner-only RPC and byte-matched downloads, both peer lists empty and peer downloads denied");
} finally {
  const cleanup = [];
  if (paths.length) {
    const result = await storage(admin).remove(paths.map(entry => entry.path));
    if (result.error || result.data?.length !== paths.length) cleanup.push("storage");
  }
  for (const id of users) {
    if ((await admin.auth.admin.deleteUser(id)).error) cleanup.push("user");
  }
  assert.deepEqual(cleanup, []);
  console.log("PASS disposable fixture cleanup", users.length, "accounts", paths.length, "objects");
}
