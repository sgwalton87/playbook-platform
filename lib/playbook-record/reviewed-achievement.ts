export const categories = ["academic","athletic","career","service","leadership","financial_literacy",
  "entrepreneurship","creative","civic","personal_growth","other"];
export type Draft = { title:string; category:string; description:string; evidenceTitle:string; evidenceUrl:string; reflection:string };
export type Command = { requestId:string; consent:true; proposed:Draft };

export function validateDraft(draft: Draft): string | null {
  if (!draft.title.trim() || draft.title.length > 500) return "Enter a title of up to 500 characters.";
  if (!categories.includes(draft.category)) return "Choose a category.";
  if (draft.evidenceTitle.length > 500 || draft.reflection.length > 20000 || draft.description.length > 20000)
    return "Shorten the evidence title to 500 characters and each note to 20,000 characters.";
  if (draft.evidenceUrl) {
    const message = "Enter a complete http or https evidence link without sign-in details.";
    if (!/^https?:\/\/\S+$/i.test(draft.evidenceUrl) || draft.evidenceUrl.length > 2048) return message;
    try {
      const url = new URL(draft.evidenceUrl);
      if (url.username || url.password) return message;
    } catch { return message; }
  }
  return null;
}

export function isCommand(body: unknown): body is Command {
  if (!body || typeof body !== "object" || Object.keys(body).sort().join() !== "consent,proposed,requestId") return false;
  const { consent, requestId, proposed } = body as Command;
  return consent === true && typeof requestId === "string" &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(requestId) &&
    !!proposed && typeof proposed === "object" &&
    Object.keys(proposed).sort().join() === "category,description,evidenceTitle,evidenceUrl,reflection,title" &&
    Object.values(proposed).every(value => typeof value === "string" && !value.includes("\0")) &&
    !validateDraft(proposed);
}
