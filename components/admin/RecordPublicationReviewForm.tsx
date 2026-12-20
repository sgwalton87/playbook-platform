"use client";

import { useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabaseClient";
import { recordPublicationFields } from "@/lib/record/publication";

const reviewedFields = [
  "display_name", "service_title", "service_hours", "leadership_title", "skill_label", "work_title", "project_title",
] as const;

export default function RecordPublicationReviewForm() {
  const [action, setAction] = useState("verify_adult");
  const [field, setField] = useState<(typeof reviewedFields)[number]>("display_name");
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const fieldReview = action === "approve_field" || action === "revoke_field";
  const approval = action === "verify_adult" || action === "verify_guardian" || action === "approve_field";

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback("");
    setError("");
    const input = new FormData(event.currentTarget);
    const scholar = String(input.get("scholar") ?? "").trim();
    const expires = String(input.get("expires") ?? "");
    setPending(true);
    try {
      const result = await supabase.rpc("review_record_publication", {
        scholar,
        review_reference: String(input.get("reference") ?? "").trim(),
        review_action: action,
        expires_at: approval ? expires + "T00:00:00Z" : null,
        source: fieldReview ? field === "display_name" ? scholar : String(input.get("source") ?? "").trim() : null,
        field_name: fieldReview ? field : null,
        approved_label: action === "approve_field" && field !== "service_hours" ? String(input.get("label") ?? "").trim() : null,
      });
      if (result.error) {
        setError("code" in result.error && result.error.code === "42501" ? "Your reviewer access is unavailable." : "Review was rejected. Check the case, source, and validity date.");
      } else {
        setFeedback("Review recorded. The Scholar controls publication.");
      }
    } catch {
      setError("Review could not be confirmed. Check its current state before retrying.");
    } finally {
      setPending(false);
    }
  }

  return <form onSubmit={submit}>
    <p>Use a completed private verification case. Enter reference IDs only. Keep identity and guardian documents in the existing restricted case.</p>
    <fieldset disabled={pending}>
      <legend>Record a publication review</legend>
      <p><label>Scholar ID <input name="scholar" required /></label></p>
      <p><label>Verification case ID <input name="reference" required /></label></p>
      <p><label>Decision <select value={action} onChange={event => {
        setFeedback("");
        setError("");
        setAction(event.currentTarget.value);
      }}>
        <option value="verify_adult">Confirm verified adult eligibility</option>
        <option value="verify_guardian">Confirm verified guardian authorization</option>
        <option value="revoke_eligibility">Withdraw publication eligibility</option>
        <option value="approve_field">Approve a Record field</option>
        <option value="revoke_field">Withdraw a Record field approval</option>
      </select></label></p>
      {approval && <p><label>Validity ends on this date (UTC) <input type="date" name="expires" required /></label></p>}
      {fieldReview && <>
        <p><label>Record field <select value={field} onChange={event => setField(event.currentTarget.value as typeof field)}>
          {reviewedFields.map(key => <option key={key} value={key}>{recordPublicationFields[key]}</option>)}
        </select></label></p>
        {field !== "display_name" && <p><label>Record source ID <input name="source" required /></label></p>}
        {action === "approve_field" && field !== "service_hours" && <p><label>Reviewed public label <input name="label" required maxLength={120} /></label></p>}
      </>}
      <p key={action + field}><label><input type="checkbox" required /> I verified this decision against the referenced private case and checked the applicable publication policy.</label></p>
      <button disabled={pending} type="submit">Save review decision</button>
    </fieldset>
    {feedback && <p role="status">{feedback}</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}
