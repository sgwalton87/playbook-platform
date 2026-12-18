import type { CredentialReviewReadiness } from "@/lib/scholar/credential-review-readiness";

const holdInstructions = {
  "invalid-evidence": "Confirm the notice and response dates before continuing.",
  "notice-not-verified": "Confirm that the learner can access the current notice.",
  "accommodation-pending": "Resolve the accessibility request and confirm the learner has time to respond.",
  "response-not-verified": "Check whether a learner response was received. Do not assume there was no reply.",
  "response-not-reviewed": "Read the learner’s response before considering a decision.",
} satisfies Record<Extract<CredentialReviewReadiness, { status: "hold" }>["reason"], string>;

const showDate = (timestamp: number) => new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
}).format(timestamp);

/**
 * Presentational only, for an authorized staff case view. This component must
 * not receive learner identifiers or raw case information and performs no writes.
 */
export function CredentialReviewStatus({ readiness }: { readiness: CredentialReviewReadiness }) {
  const due = readiness.status === "awaiting-response" ? new Date(readiness.dueAt) : null;
  if (due && !Number.isFinite(due.getTime())) {
    return <div role="status"><strong>Review on hold</strong><p>{holdInstructions["invalid-evidence"]}</p></div>;
  }
  return (
    <div role="status">
      {readiness.status === "hold" ? (
        <>
          <strong>Review on hold</strong>
          <p>{holdInstructions[readiness.reason]}</p>
        </>
      ) : readiness.status === "awaiting-response" ? (
        <>
          <strong>Waiting for the learner’s response</strong>
          <p>Response window ends <time dateTime={due?.toISOString()}>{showDate(readiness.dueAt)} UTC</time>.</p>
        </>
      ) : (
        <>
          <strong>Ready for human review</strong>
          <p>This status does not record a decision. Confirm your assignment and complete the independent review before taking action.</p>
        </>
      )}
    </div>
  );
}
