import InvitationCenter from "@/components/invitations/InvitationCenter";
import PendingInvitations from "@/components/invitations/PendingInvitations";

export default async function InvitationsPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  return (await searchParams).view === "pending" ? <PendingInvitations /> : <InvitationCenter />;
}
