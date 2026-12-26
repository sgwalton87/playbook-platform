import { randomBytes } from "node:crypto";
import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { sendPlaybookEmail } from "@/lib/email/emailService";
import { sealStore } from "@/lib/playbook-record/seal-store";
import {
  prepareSupervisorEmail,
  decideSupervisorRequest,
  hash,
  verifiedEntry,
  type Assignment,
  type Invitation,
} from "@/lib/playbook-record/supervisor-proof";

const headers = {
  "Cache-Control": "private, no-store",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};
const reply = (body: object, status = 200) =>
  Response.json(body, { status, headers });
const fail = (message: string, status = 409) =>
  new Response(message, { headers, status });

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id");
  if (!id || !/^[a-f0-9]{40}$/.test(id))
    return fail("Invalid record number.", 400);
  try {
    const store = sealStore();
    if (new URL(request.url).origin !== store.origin)
      return fail("Use the official verification address.");
    const digest = await store.check(id);
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error();
    const nonce = randomBytes(16).toString("hex");
    return new Response(
      `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verify a Playbook DSR</title>
 <main><h1>Playbook • Digital Scholar Record™</h1><p>Seal <code style="overflow-wrap:anywhere">${id}</code> is current.</p>
 <p>This number alone cannot confirm the document. Choose the original PDF to check for changes. It stays on your device.</p>
 <label>Check PDF <input type="file" accept="application/pdf"></label><p role="status">File not checked.</p></main>
 <script nonce="${nonce}">const field=document.querySelector("input"),statusLine=document.querySelector("[role=status]");
 field.onchange=async()=>{const file=field.files[0];statusLine.textContent="File not checked.";if(!file)return;
 try{const bytes=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
 if(field.files[0]===file)statusLine.textContent=Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("")==="${digest}"?"Exact match to the signed PDF.":"Mismatch. Do not rely on this copy."}
 catch{statusLine.textContent="Could not check this file."}};</script></html>`,
      {
        headers: {
          ...headers,
          "Content-Type": "text/html; charset=utf-8",
          "Content-Security-Policy":
            "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; script-src 'nonce-" +
            nonce +
            "'",
        },
      },
    );
  } catch {
    return fail(
      "Playbook cannot confirm this seal. Request a current copy from the scholar.",
    );
  }
}

export async function POST(request: Request) {
  const { user, supabase } = await requireUser();
  if (!user)
    return fail(
      "Sign in with the invited account, then reopen the email link.",
      401,
    );
  if (process.env.DSR_ENABLED !== "true" || (process.env.VERCEL && process.env.VERCEL_ENV !== "production"))
    return fail("Official seals are off on this site. You can still save an unofficial DSR or get help with verification.", 503);
  try {
    const store = sealStore();
    if (request.headers.get("origin") !== store.origin)
      return fail("Open the official Playbook site.", 403);
    const actor = user.id;
    const learner = () =>
      requireLearnerAuthority(supabase, actor, {
        requireOnboarding: true,
        requireActiveOwner: true,
      }).catch(() => null);
    const denied = () => fail("Check your learner account and reopen your Record.", 403);
    if (
      request.headers
        .get("content-type")
        ?.startsWith("application/x-www-form-urlencoded")
    ) {
      const data = await request.formData();
      if (data.get("owner") !== actor || data.get("action") !== "seal")
        return fail("Check your account.");
      const pathway = await learner();
      if (!pathway) return denied();
      const stillAllowed = async () => (await learner()) === pathway;
      const bytes = await store.seal(actor, data.getAll("include").map(String), stillAllowed);
      if (!bytes || !(await stillAllowed())) return denied();
      return new Response(new Uint8Array(bytes), {
        headers: {
          ...headers,
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="verified-dsr.pdf"',
        },
      });
    }
    if (
      request.headers.get("content-type")?.split(";")[0] !== "application/json"
    )
      return fail("Invalid request.", 415);
    const body = await request.json();
    if (body.action === "open" || body.action === "decide") {
      if (
        !user.email_confirmed_at ||
        !user.email ||
        typeof body.token !== "string" ||
        !/^[\w-]{43}$/.test(body.token)
      )
        return fail("Sign in with your verified email.", 403);
      const token = hash(body.token);
      const { snapshot, invitation } = await store.exchange<{
        snapshot: Assignment;
        invitation: Invitation;
      }>("open", actor, { token });
      if (snapshot.email !== user.email || snapshot.supervisor !== actor)
        return fail("Check the invited account.", 403);
      if (body.action === "open")
        return reply({
          entry: snapshot.entry,
          signer: snapshot.signer,
          digest: invitation.digest,
        });
      if (
        body.signer !== snapshot.signer ||
        body.digest !== invitation.digest ||
        body.confirm !== true
      )
        return fail("Review the entry and sign again.");
      await decideSupervisorRequest(
        snapshot,
        invitation,
        { id: actor, verifiedEmail: user.email },
        body.token,
        body.decision,
        Date.now(),
        async (_, receipt) =>
          store.exchange<boolean>("decide", actor, {
            token,
            snapshot,
            receipt: { ...receipt, signer: snapshot.signer },
          }),
      );
      return reply({ recorded: true });
    }
    if (body.owner !== actor) return fail("Check your account.", 403);
    const pathway = await learner();
    if (!pathway) return denied();
    if (body.action === "match") {
      try {
        await store.exchange("match", actor, {
          id: body.id,
          kind: body.kind,
          signer: body.signer,
          email: body.email,
          organization: body.organization,
        });
        return reply({ matched: true });
      } catch {
        return fail(
          "No current match. Check the school and connected supervisor or use Get help below.",
        );
      }
    }
    const rows = await store.list(actor);
    if (body.action === "list") {
      const unassigned = await store.exchange("unassigned", actor);
      if ((await learner()) !== pathway) return denied();
      return reply({
        unassigned,
        items: rows.map((s) => ({
          id: s.assignment.id,
          entry: s.entry,
          signer: s.assignment.signer,
          status: verifiedEntry(s, actor, Date.now())
            ? "verified"
            : (s.receipt?.decision ??
              (s.until && s.until > Date.now() ? "pending" : "ready")),
          digest: s.receipt?.digest,
        })),
      });
    }
    if (body.action !== "invite" || body.consent !== true)
      return fail("Confirm before sending.");
    const a = rows.find((s) => s.assignment.id === body.id)?.assignment;
    if (
      !a ||
      a.signer !== body.signer ||
      a.email !== body.email ||
      a.entry.organization !== body.organization ||
      JSON.stringify(a.entry) !== JSON.stringify(body.entry)
    )
      return fail(
        "Check the entry and supervisor details. Reload and try again.",
      );
    const { invitation, email } = prepareSupervisorEmail(
      a,
      actor,
      true,
      store.origin,
      Date.now(),
    );
    if ((await learner()) !== pathway) return denied();
    await store.exchange("invite", actor, { invitation, snapshot: a });
    if ((await learner()) !== pathway) {
      await store.exchange("cancel", actor, { token: invitation.tokenHash });
      return denied();
    }
    try {
      const result = await sendPlaybookEmail({
        ...email,
        fromType: "onboarding",
      });
      if (!result.accepted.length) throw new Error();
    } catch {
      await store.exchange("cancel", actor, { token: invitation.tokenHash });
      return fail("Email could not be sent. Try again.", 503);
    }
    return reply({ sent: true });
  } catch {
    return fail(
      "This request is unavailable, expired or already used. Return to your record to check its status.",
    );
  }
}
