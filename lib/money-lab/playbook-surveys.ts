/** Playbook Series Inc. survey copy. V1 mirrors the verified standalone draft definitions.
 * Choice IDs are scoped to instrument version + question. Never edit a released version.
 * This catalog does not create sessions, store answers, or award learning credit.
 */
type SurveyId = "grade-school" | "transition-age-youth" | "adults" | "retirement" | "post-feedback";
type Choice = Readonly<{ id: string; label: string }>;
type Question = Readonly<{
  id: string;
  prompt: string;
  required: false;
} & ({ kind: "dropdown"; choices: readonly Choice[] } | { kind: "paragraph" })>;

export type PlaybookSurveyDefinition = Readonly<{
  id: SurveyId;
  title: string;
  version: number;
  phase: "baseline" | "post";
  questions: readonly Question[];
}>;

const surveyCatalog = [
  { id: "grade-school", title: "Playbook Series Inc. | Money Lab: Grade School", version: 1, phase: "baseline", questions: [
    dropdown("grade-band", "What grade are you in?", ["Grades 4–5","Grades 6–8","Another grade","Prefer not to answer"]),
    dropdown("confidence", "How confident are you making a plan for money you get?", ["Not yet confident","A little confident","Somewhat confident","Very confident","Not sure or prefer not to answer"]),
    dropdown("priority", "Which money skill would you most like to practice?", ["Plan what to spend and save","Save toward something","Compare prices","Tell needs from wants","Spot unsafe game or online purchases","Not sure"]),
    dropdown("practice", "You have $12 and want to save $5. What’s the most you can spend today?", ["$5","$7","$12","Not sure"]),
    dropdown("barrier", "What makes learning about money harder?", ["Nobody has shown me yet","Money words are confusing","I don’t get to practice","I worry about getting it wrong","Nothing right now","Prefer not to answer"]),
    dropdown("format", "How would you like to practice?", ["A short game","A story with choices","Try it with a group","A worksheet","No preference"]),
    paragraph("reflection", "What else would you like us to know about learning money skills?"),
  ] },
  { id: "transition-age-youth", title: "Playbook Series Inc. | Money Lab: Transition-Age Youth (16–24)", version: 1, phase: "baseline", questions: [
    dropdown("age-band", "Which age range fits you?", ["16–17","18–20","21–24","Prefer not to answer"]),
    dropdown("confidence", "How confident are you taking your next money step?", ["Not yet confident","A little confident","Somewhat confident","Very confident","Not sure or prefer not to answer"]),
    dropdown("priority", "Which money skill would help most right now?", ["Read a paycheck","Budget with uneven pay","Open a bank account","Build credit or handle debt","Pay for college or training","Plan rent, transportation, or emergency savings","Avoid scams","Not sure"]),
    dropdown("practice", "You have $120 after tax and $75 in bills. How much is left before other spending?", ["$25","$45","$75","Not sure"]),
    dropdown("barrier", "What makes that task hardest?", ["Not enough or irregular money","Rules or terms are confusing","Hard to find trusted help","Time, internet, language, or access barriers","Something else","No barrier","Prefer not to answer"]),
    dropdown("format", "How would you prefer to learn?", ["A short online lesson","An in-person workshop","A live online workshop","A worksheet or checklist","No preference"]),
    paragraph("reflection", "What else would you like us to know about learning money skills?"),
  ] },
  { id: "adults", title: "Playbook Series Inc. | Money Lab: Adults 25–55", version: 1, phase: "baseline", questions: [
    dropdown("life-context", "What are you balancing right now?", ["Steady work","Variable work or self-employment","Changing jobs or looking for work","Caregiving or supporting family","Another situation","Prefer not to answer"]),
    dropdown("confidence", "How confident are you taking your next money step?", ["Not yet confident","A little confident","Somewhat confident","Very confident","Not sure or prefer not to answer"]),
    dropdown("priority", "What one money task would you most like help with this month?", ["Pay bills with uneven income","Build emergency savings","Manage credit or pay down debt","Understand paychecks, benefits, or taxes","Plan for housing or family costs","Learn investing or retirement basics","Avoid scams and high fees","Something else","Not sure"]),
    dropdown("barrier", "What makes that task hardest?", ["Not enough or irregular money","Rules or terms are confusing","Hard to find trusted help","Time, internet, language, or access barriers","Something else","No barrier","Prefer not to answer"]),
    dropdown("takeaway", "What would you most like to leave with?", ["A practical budget","An emergency savings plan","A credit or debt checklist","A benefits or retirement account checklist","A comparison worksheet","Trusted resources","Not sure"]),
    dropdown("format", "How would you prefer to learn?", ["A short online lesson","An in-person workshop","A live online workshop","A worksheet or checklist","No preference"]),
    paragraph("reflection", "What do you wish a money class understood about your life right now?"),
  ] },
  { id: "retirement", title: "Playbook Series Inc. | Money Lab: Retirement", version: 1, phase: "baseline", questions: [
    dropdown("life-context", "Where are you in your retirement journey?", ["Exploring retirement","Planning to retire within a few years","Recently retired","Retired for several years","Working while retired","Helping plan for someone I support","Prefer not to answer"]),
    dropdown("confidence", "How confident are you taking your next money step?", ["Not yet confident","A little confident","Somewhat confident","Very confident","Not sure or prefer not to answer"]),
    dropdown("priority", "What one retirement money task would you most like to understand?", ["Budgeting on retirement income","Social Security or pensions","Withdrawals and tax questions","Health or long-term care costs","Debt or housing costs","Organizing documents and beneficiary questions","Avoiding scams or financial exploitation","Something else","Not sure"]),
    dropdown("barrier", "What makes that task hardest?", ["Not enough or irregular money","Rules or terms are confusing","Hard to find trusted help","Time, internet, language, or access barriers","Something else","No barrier","Prefer not to answer"]),
    dropdown("takeaway", "What would you most like to leave with?", ["A monthly spending worksheet","Questions about retirement income","A care-cost worksheet","A paperwork and beneficiary checklist","A scam safety checklist","Trusted resources","Not sure"]),
    dropdown("format", "How would you prefer to learn?", ["A short online lesson","An in-person workshop","A live online workshop","A worksheet or checklist","No preference"]),
    paragraph("reflection", "What do you wish a money class understood about this stage of your life?"),
  ] },
  { id: "post-feedback", title: "Playbook Series Inc. | Post-Course & Workshop Feedback", version: 1, phase: "post", questions: [
    dropdown("mode", "How did you take part?", ["Online course","In-person workshop","Live online workshop","Prefer not to answer"]),
    dropdown("confidence", "How confident are you taking your next money step?", ["Not yet confident","A little confident","Somewhat confident","Very confident","Not sure or prefer not to answer"]),
    dropdown("usefulness", "How useful was what you practiced today?", ["Not useful yet","A little useful","Somewhat useful","Very useful","Not sure"]),
    dropdown("next-step", "What can you do next with what you learned?", ["Make a plan or budget","Practice comparing options","Ask a trusted person a question","Use a worksheet or resource","I’m not sure yet","Something else"]),
    dropdown("barrier", "What would have made it easier to learn?", ["More time or practice","Clearer examples","Language or accessibility support","A different format","Nothing right now","Something else","Prefer not to answer"]),
    dropdown("follow-up", "What follow-up would help most?", ["A short refresher","Another practice activity","A checklist or worksheet","A workshop or live Q&A","No follow-up needed","Not sure"]),
    paragraph("reflection", "What else would you like us to know, or what should we change?"),
  ] },
] satisfies PlaybookSurveyDefinition[];

function dropdown(id: string, prompt: string, labels: readonly string[]): Question {
  return { id, prompt, required: false, kind: "dropdown",
    choices: labels.map((label, index) => ({ label, id: `choice-${index + 1}` })) };
}

function paragraph(id: string, prompt: string): Question {
  return { id, prompt, required: false, kind: "paragraph" };
}

for (const definition of surveyCatalog) {
  for (const question of definition.questions) {
    if (question.kind === "dropdown") {
      question.choices.forEach(Object.freeze);
      Object.freeze(question.choices);
    }
    Object.freeze(question);
  }
  Object.freeze(definition.questions);
  Object.freeze(definition);
}
Object.freeze(surveyCatalog);

export function getPlaybookSurvey(id: string, version: number): PlaybookSurveyDefinition | undefined {
  return surveyCatalog.find(survey => survey.id === id && survey.version === version);
}

export function listPlaybookSurveys(): readonly PlaybookSurveyDefinition[] {
  return surveyCatalog;
}

/** Validates the response shape, not the person's finances or eligibility. No persistence. */
export function validatePlaybookSurveyAnswers(
  id: string,
  version: number,
  answers: unknown,
): boolean {
  const survey = getPlaybookSurvey(id, version);
  if (!survey || answers === null || typeof answers !== "object" || Array.isArray(answers)) return false;
  const prototype = Object.getPrototypeOf(answers);
  if (prototype !== null && prototype !== Object.prototype) return false;
  return Object.entries(answers).every(([key, answer]) => {
    const question = survey.questions.find(item => item.id === key);
    if (!question || typeof answer !== "string") return false;
    return question.kind === "dropdown"
      ? question.choices.some(choice => choice.id === answer)
      : answer.length <= 1000;
  });
}
