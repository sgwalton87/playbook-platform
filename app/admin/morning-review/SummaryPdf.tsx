import { useState } from "react";
import type { Report } from "@/lib/morning-review/report";
import { ReportFile } from "../ReportFile";

export default function SummaryPdf({ report }: { report: Report }) {
  const [file, setFile] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function prepare() {
    setBusy(true);
    setFailed(false);
    try {
      const { renderSummary } = await import("./renderSummary");
      const blob = await renderSummary(report);
      setFile(new File([blob], "playbook-morning-review.pdf", { type: "application/pdf" }));
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  if (file) return <ReportFile file={file} label="Download morning summary (PDF)" />;
  return <>
    <p role="status">{busy ? "Creating your summary…" : "Prepare the PDF, then choose Open PDF or save a copy."}</p>
    <button type="button" disabled={busy} onClick={prepare}>
      {busy ? "Preparing PDF…" : "Prepare summary PDF"}
    </button>
    {failed && <p role="alert">Could not prepare the PDF. Try again or print the page in Safari.</p>}
  </>;
}
