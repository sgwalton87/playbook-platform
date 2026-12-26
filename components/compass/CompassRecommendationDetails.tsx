import type { CompassRecommendation } from "@/lib/compass";

/** Bump when recommendation interpretation, confidence, or disclosed inputs change. */
export const COMPASS_GUIDANCE_VERSION = "1.2";

export default function CompassRecommendationDetails({ recommendation, missingInputs, generatedAt }: {
  recommendation: CompassRecommendation;
  missingInputs: readonly string[];
  generatedAt?: string;
}) {
  return (
    <details>
      <summary>Why this recommendation?</summary>
      {recommendation.reasons.length > 0 && (
        <ul>{recommendation.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
      )}
      <dl>
        <dt>Confidence</dt>
        <dd>{missingInputs.length ? "Limited: some inputs are missing." : "Based on available inputs, not a prediction."}</dd>
        <dt>Missing inputs</dt>
        <dd>{missingInputs.length ? missingInputs.join(", ") : "None identified for this guidance."}</dd>
        <dt>Generated</dt>
        <dd>{generatedAt
          ? <time dateTime={generatedAt}>{new Date(generatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time>
          : "Not recorded"}</dd>
        <dt>Guidance version</dt>
        <dd>{COMPASS_GUIDANCE_VERSION}</dd>
      </dl>
      <p><a href="#compass-record-evidence">Review currently available Record evidence</a>. Evidence is checked each time you open it.</p>
    </details>
  );
}
