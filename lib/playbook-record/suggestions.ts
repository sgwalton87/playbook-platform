import type { SavedAchievement } from "./achievement-list";

export type Suggestion = {
  sourceId: string;
  original: string;
  text: string;
  state: "proposed" | "deferred" | "dismissed" | "accepted";
};

// A suggestion is local editorial text. It carries no issuer or verified fields.
export function suggestSummary(entry:Pick<SavedAchievement,"title"|"sourceId">):Suggestion {
  const title = entry.title.replace(/\s+/g," ").trim();
  const text = "One achievement I’d like to highlight is “" + title + "”.";
  return {sourceId:entry.sourceId,original:text,text,state:"proposed"};
}

export type Decision = "defer"|"dismiss"|"accept"|"resume"|{edit:string};

export function decide(s:Suggestion, action:Decision):Suggestion {
  if (s.state === "deferred" && action === "resume") return {...s,state:"proposed"};
  if (s.state !== "proposed") return s;
  if (typeof action === "object") return {...s,text:action.edit};
  if (action === "dismiss") return {...s,state:"dismissed"};
  if (action === "defer") return {...s,state:"deferred"};
  if (action === "accept" && s.text.trim() && s.text.trim().length<=600)
    return {...s,state:"accepted",text:s.text.trim()};
  return s;
}
