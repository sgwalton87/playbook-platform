/** Session-local goal revision. Free text never selects or confers a credential. */
export type CareerPlan = Readonly<{
  revision: number;
  path: string;
  motivation: string;
  evidence: string;
  firstStep: string;
}>;

export function snapshotCareerPlan(fields: readonly string[], revision: number): CareerPlan {
  const [path, motivation, evidence, firstStep] = fields.map(value => value.trim());
  if (!Number.isSafeInteger(revision) || revision < 1 || fields.length !== 4 || !path) {
    throw new Error("A named path and valid revision are required.");
  }
  return Object.freeze({revision, path, motivation, evidence, firstStep});
}
