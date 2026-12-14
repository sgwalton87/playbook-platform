export type NetworkCounts = { version: 1; active: number; pending: number; helpers: number };

export function isNetworkCounts(data: unknown): data is NetworkCounts {
  if (!data || typeof data !== "object") return false;
  const row = data as Partial<NetworkCounts>;
  return row.version === 1 && [row.active,row.pending,row.helpers].every(value =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0) &&
    Number(row.helpers) <= Number(row.active);
}

export function learnerGuidance({active,pending,helpers}: NetworkCounts) {
  const items = [];
  if (pending) items.push({title:"Follow up on invitations",reason:`${pending} pending`,
    action:"Check whether the people you invited received their invitations."});
  if (!active && !pending) items.push({title:"Start your support network",reason:"No active connections",
    action:"Choose someone you trust and decide what you want help with."});
  if (active) items.push(helpers
    ? {title:"Plan a support request",reason:`${helpers} connections with task permission`,
       action:"Choose one application task to discuss with a supporter who can help."}
    : {title:"Review support permissions",reason:"No connections with task permission",
       action:"Check your current connections before deciding whether anyone needs task access."});
  return items;
}
