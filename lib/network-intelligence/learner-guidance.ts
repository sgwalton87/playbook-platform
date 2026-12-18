export type NetworkCounts = { version: 1; active: number; pending: number; helpers: number; requestsAvailable?: boolean };

export function isNetworkCounts(data: unknown): data is NetworkCounts {
  if (!data || typeof data !== "object") return false;
  const row = data as Partial<NetworkCounts>;
  return row.version === 1 && [row.active,row.pending,row.helpers].every(value =>
    typeof value === "number" && Number.isSafeInteger(value) && value >= 0) &&
    Number(row.helpers) <= Number(row.active);
}

export function learnerGuidance({active,pending,helpers,requestsAvailable}: NetworkCounts) {
  const items = [];
  if (pending) items.push({key:"follow_up",title:"Follow up on invitations",reason:`${pending} pending`,
    action:"Review who is still waiting, draft a reminder or withdraw an invitation.",
    label:"View pending invitations",href:"/invitations?view=pending"});
  if (!active && !pending) items.push({key:"invite",title:"Start your support network",reason:"No active connections",
    action:"Choose someone you trust and the role they will have.",
    label:"Invite a supporter",href:"/invitations"});
  if (helpers && requestsAvailable !== true) {
    items.push({key:"team",title:"Review your support team",reason:"Support requests are temporarily unavailable",
      action:"You can still see who has permission to help with tasks and manage their access.",
      label:"View connections",href:"/support-network"});
  } else if (active) items.push(helpers
    ? {key:"request",title:"Plan a support request",reason:`${helpers} connection${helpers===1?"":"s"} with task permission`,
       action:"Choose an application and a supporter. Review your message before sending.",
       label:"Start a support request",href:"/application-workspaces?view=request"}
    : {key:"permissions",title:"Review support permissions",reason:"No connections with task permission",
       action:"See who has access and what they can help with.",
       label:"Review connections",href:"/support-network"});
  return items;
}
