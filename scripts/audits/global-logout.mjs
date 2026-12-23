// Disposable QA only. Inspect aggregate counts for the two freshly created fixture IDs.
import assert from "node:assert/strict";
import { logout } from "../../lib/auth/logout.ts";

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export async function verifyGlobalLogout({ owner, peer, client, peerClient, query }) {
  if (![owner, peer].every(id => typeof id === "string" && uuid.test(id)) || owner === peer) {
    throw Error("Two distinct synthetic learners required");
  }
  const counts = () => query(`
    select (select count(*) from auth.sessions where user_id='${owner}'),
           (select count(*) from auth.sessions where user_id='${peer}'),
           (select count(*) from auth.users where id in ('${owner}','${peer}')),
           (select count(*) from public.profiles where id in ('${owner}','${peer}'))`);
  assert.equal(await counts(), "2|1|2|2", "Missing two owner sessions, peer session or identities");
  assert.equal((await logout(client)).ok, true, "Application logout failed");
  assert.equal(await counts(), "0|1|2|2", "Global logout or account preservation failed");
  const result = await peerClient.auth.getUser();
  assert.ok(!result.error && result.data?.user?.id === peer, "Peer sign-in changed");
}
