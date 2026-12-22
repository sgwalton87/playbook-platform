// Server-only policy. Load assignments, identities and revisions from trusted stores.
// Never deserialize these objects from request bodies.
import {
  createHash,
  randomBytes,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";

export type Entry = {
  name?: string;
  kind: "activity" | "accomplishment";
  id: string;
  owner: string;
  revision: string;
  title: string;
  organization: string;
  dates: string;
  hours: number | null;
  details: string;
};
export type Assignment = {
  signer?: string;
  id: string;
  supervisor: string;
  email: string;
  entry: Entry;
  expiresAt: number;
  revoked: boolean;
  authorized: boolean;
};
type Actor = { id: string; verifiedEmail: string };
export type Invitation = {
  recipient: string;
  assignment: string;
  digest: string;
  tokenHash: string;
  expiresAt: number;
};
type Receipt = {
  assignment: string;
  supervisor: string;
  digest: string;
  decision: "confirmed" | "declined" | "corrections";
  decidedAt: number;
};
export type State = {
  entry: Entry;
  assignment: Assignment;
  receipt: Receipt | null;
};

export const hash = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");
const digest = (e: Entry) =>
  hash(
    JSON.stringify([
      e.name,
      e.kind,
      e.id,
      e.owner,
      e.revision,
      e.title,
      e.organization,
      e.dates,
      e.hours,
      e.details,
    ]),
  );
function check(valid: unknown): asserts valid {
  if (!valid) throw new Error("Current independent verification required");
}
function active(a: Assignment, now: number) {
  const e = a.entry;
  return (
    a.authorized === true &&
    a.revoked === false &&
    Number.isSafeInteger(a.expiresAt) &&
    a.expiresAt > now &&
    a.supervisor !== e.owner &&
    [a.id, a.supervisor, e.id, e.owner, e.revision, e.title].every(
      (x) => typeof x === "string" && x.trim(),
    ) &&
    ["activity", "accomplishment"].includes(e.kind) &&
    /^\S+@\S+\.\S+$/.test(a.email) &&
    (e.hours === null || (Number.isFinite(e.hours) && e.hours >= 0))
  );
}

// Send only after consent and authorization. Persist only invitation, never the raw token.
// A GET cannot commit a decision. Require the assigned verified account and an explicit POST.
export function prepareSupervisorEmail(
  a: Assignment,
  owner: string,
  consent: boolean,
  origin: string,
  now: number,
) {
  const url = new URL("/record/verify", origin);
  check(
    url.protocol === "https:" &&
      url.origin === origin &&
      active(a, now) &&
      owner === a.entry.owner &&
      consent === true,
  );
  const token = randomBytes(32).toString("base64url");
  url.hash = "invite=" + token;
  const invitation: Invitation = {
    recipient: hash(JSON.stringify([a.supervisor, a.email])),
    assignment: a.id,
    digest: digest(a.entry),
    tokenHash: hash(token),
    expiresAt: Math.min(a.expiresAt, now + 48 * 60 * 60 * 1000),
  };
  return {
    invitation,
    email: {
      to: a.email,
      subject: "Please review a Digital Scholar Record™ entry",
      text:
        "Sign in to review one entry you supervised. Confirm only what you can verify. You can also request corrections or decline. This link expires within 48 hours. Opening this link does not approve the entry.\n" +
        url.href,
    },
  };
}

// Adapter must atomically consume the pending invitation and store the receipt in one transaction.
export async function decideSupervisorRequest(
  a: Assignment,
  invite: Invitation,
  actor: Actor,
  token: string,
  decision: Receipt["decision"],
  now: number,
  consume: (invite: Invitation, receipt: Receipt) => Promise<boolean>,
) {
  check(
    active(a, now) &&
      a.id === invite.assignment &&
      invite.digest === digest(a.entry) &&
      invite.recipient === hash(JSON.stringify([a.supervisor, a.email])) &&
      now < invite.expiresAt &&
      hash(token) === invite.tokenHash &&
      actor.id === a.supervisor &&
      actor.verifiedEmail === a.email &&
      (decision === "confirmed" ||
        decision === "declined" ||
        decision === "corrections"),
  );
  const receipt: Receipt = {
    assignment: a.id,
    supervisor: actor.id,
    digest: invite.digest,
    decision,
    decidedAt: now,
  };
  check(await consume(invite, receipt));
  return receipt;
}

export function verifiedEntry(s: State, owner: string, now: number) {
  const { entry, assignment: a, receipt: r } = s;
  return (
    !!r &&
    active(a, now) &&
    entry.owner === owner &&
    r.assignment === a.id &&
    r.supervisor === a.supervisor &&
    r.decision === "confirmed" &&
    Number.isSafeInteger(r.decidedAt) &&
    r.decidedAt > 0 &&
    r.decidedAt <= now &&
    r.digest === digest(a.entry) &&
    r.digest === digest(entry)
  );
}

function scope(owner: string, states: State[], now: number) {
  check(states.length && states.every((s) => verifiedEntry(s, owner, now)));
  check(
    new Set(states.map((s) => s.entry.kind + "/" + s.entry.id)).size ===
      states.length,
  );
  return hash(
    JSON.stringify(
      states.map((s) => [
        digest(s.entry),
        s.assignment.id,
        s.assignment.supervisor,
        s.receipt?.decidedAt,
      ]),
    ),
  );
}

// Detached receipt for a private registry. Never accept a PDF or a public key from a caller for issuance.
export async function issueRecord(
  owner: string,
  read: () => Promise<State[]>,
  key: KeyObject,
  render: (
    entries: ReadonlyArray<Entry>,
    serial: string,
  ) => Promise<Uint8Array>,
  clock = Date.now,
) {
  check(key.type === "private" && key.asymmetricKeyType === "ed25519");
  const states = await read();
  const expected = scope(owner, states, clock());
  const serial = randomBytes(20).toString("hex");
  const bytes = await render(
    states.map((s) => ({ ...s.entry })),
    serial,
  );
  const latest = await read();
  const issuedAt = clock();
  check(bytes.length && expected === scope(owner, latest, issuedAt));
  const manifest = JSON.stringify([
    "playbook-dsr-v1",
    serial,
    issuedAt,
    expected,
    hash(bytes),
  ]);
  const signature = sign(null, Buffer.from(manifest), key).toString(
    "base64url",
  );
  return {
    bytes,
    receipt: { serial, issuedAt, signature, fileHash: hash(bytes) },
  };
}

// The recipient lookup must use the current registry and trusted key, never PDF-supplied status.
export function authenticRecord(
  owner: string,
  states: State[],
  bytes: Uint8Array,
  receipt: {
    serial: string;
    issuedAt: number;
    signature: string;
    revoked: boolean;
  },
  key: KeyObject,
  now: number,
) {
  return authenticDigest(owner, states, hash(bytes), receipt, key, now);
}
export function authenticDigest(
  owner: string,
  states: State[],
  fileHash: string,
  receipt: {
    serial: string;
    issuedAt: number;
    signature: string;
    revoked: boolean;
  },
  key: KeyObject,
  now: number,
) {
  try {
    check(
      receipt.revoked === false &&
        receipt.issuedAt <= now &&
        key.type === "public" &&
        key.asymmetricKeyType === "ed25519",
    );
    const manifest = JSON.stringify([
      "playbook-dsr-v1",
      receipt.serial,
      receipt.issuedAt,
      scope(owner, states, now),
      fileHash,
    ]);
    return verify(
      null,
      Buffer.from(manifest),
      key,
      Buffer.from(receipt.signature, "base64url"),
    );
  } catch {
    return false;
  }
}
