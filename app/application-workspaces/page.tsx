import Link from "next/link";
import ApplicationWorkspaceDashboard from "@/components/application-workspace/ApplicationWorkspaceDashboard";
import ApplicationSupportRequestPanel from "@/components/application-workspace/ApplicationSupportRequestPanel";
import styles from "@/components/network-intelligence/Network.module.css";

export default async function ApplicationWorkspacesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  if ((await searchParams).view !== "request") return <ApplicationWorkspaceDashboard />;
  return <main className={styles.page}>
    <Link href="/network-intelligence">← Back to network actions</Link>
    <h1>Request support</h1>
    <ApplicationSupportRequestPanel />
  </main>;
}
