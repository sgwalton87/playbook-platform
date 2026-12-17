import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Scholarship Finder | Playbook",
  description: "Discover human-reviewed scholarship opportunities and start a governed Application Workspace.",
};

export default function ScholarshipsLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <nav aria-label="Scholarship Finder" style={{ display: "flex", flexWrap: "wrap", gap: 16, padding: "16px 24px" }}>
        <Link href="/scholarships">Scholarship listings</Link>
        <Link href="/scholarships/evidence" prefetch={false}>My scholarship evidence</Link>
      </nav>
      {children}
    </>
  );
}
