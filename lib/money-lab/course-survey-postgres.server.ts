import "server-only";

import { createPrivateCourseSurveyWriter } from "./course-survey-writer.server";

type WriterDeps = Parameters<typeof createPrivateCourseSurveyWriter>[0];
type Row = Readonly<{ kind: unknown; fingerprint: unknown }>;
type Query = (
  sql: string,
  parameters: readonly (string | number | null)[],
) => Promise<{ rows: readonly Row[] }>;

const STORE_ONCE = `select kind, fingerprint from course_survey_private.store_once(
  $1::text, $2::text, $3::text, $4::text, $5::text, $6::text, $7::bigint, $8::text, $9::text, $10::jsonb
)`;

/** Inject a private parameterized DB executor. This module opens no connection and has no default binding. */
export function createPostgresCourseSurveyWriter(deps: Omit<WriterDeps, "writeOnce">, query: Query) {
  return createPrivateCourseSurveyWriter({
    ...deps,
    async writeOnce({ receipt, response }) {
      const result = await query(STORE_ONCE, [
        receipt.slot, receipt.pairingKey, receipt.courseSlug, receipt.revision,
        receipt.phase, receipt.survey.id, receipt.survey.version, receipt.disposition,
        receipt.fingerprint, response ? JSON.stringify(response.answers) : null,
      ]);
      if (result.rows.length !== 1) throw new Error("Unexpected survey receipt count.");
      const { kind, fingerprint } = result.rows[0];
      if (kind === "inserted" && fingerprint === null) return { kind };
      if (kind === "existing" && typeof fingerprint === "string" && /^[a-f0-9]{64}$/.test(fingerprint)) {
        return { kind, fingerprint };
      }
      throw new Error("Unexpected survey receipt result.");
    },
  });
}
