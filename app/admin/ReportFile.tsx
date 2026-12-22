"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export function ReportFile({ file, label, className }: {
  file: File; label: string; className?: string;
}) {
  const link = useRef<HTMLAnchorElement>(null);
  const preview = useRef<HTMLAnchorElement>(null);
  const isPdf = file.type === "application/pdf";
  const [message, setMessage] = useState("");
  const shareable = useMemo(() => {
    try {
      return !!navigator.share && !!navigator.canShare?.({ files: [file] });
    } catch { return false; }
  }, [file]);

  useEffect(() => {
    const anchor = link.current;
    if (!anchor) return;
    const open = preview.current;
    try {
      const url = URL.createObjectURL(file);
      anchor.href = url;
      if (open) open.href = url;
      return () => {
        anchor.removeAttribute("href");
        open?.removeAttribute("href");
        URL.revokeObjectURL(url);
      };
    } catch {
      anchor.hidden = true;
      if (open) open.hidden = true;
      return () => {
        anchor.hidden = false;
        if (open) open.hidden = false;
      };
    }
  }, [file]);

  async function share() {
    try {
      await navigator.share({ files: [file] });
      setMessage("Share sheet closed. Check Files if you saved a copy.");
    } catch (error) {
      setMessage(typeof error === "object" && error !== null && "name" in error && error.name === "AbortError"
        ? "Sharing canceled." : "Sharing unavailable. Try the download in Safari.");
    }
  }


  return <div style={{ marginBlock: 12 }}>
    {isPdf && <>
      <p role="status">PDF ready. {shareable ? "Open it here or use the share sheet to save it to Files." : "Open or download your copy."}</p>
      <a ref={preview} target="_blank" rel="noopener noreferrer"
        style={{display:"inline-block",padding:"12px 16px",borderRadius:10,background:"#075d56",color:"white"}}>Open PDF</a>{" "}
    </>}
    {shareable && <button type="button" onClick={share}>Share or save to Files</button>}{" "}
    <a ref={link} download={file.name} className={className}
      onClick={() => setMessage("Check Downloads for " + file.name + ". If nothing opens, try Safari.")}>{label}</a>
    <p role="status">{message || (shareable ? "On iPhone, choose Save to Files in the share sheet." : "If the download does not start, open this page in Safari.")}</p>
  </div>;
}

export function CsvExport({ csv, className }: { csv: string; className: string }) {
  const file = useMemo(() => new File([csv], "playbook-summary.csv", { type: "text/csv" }), [csv]);
  return <>
    <ReportFile key={csv} file={file} className={className} label="Download totals and displayed roles (CSV)" />
    <details>
      <summary>View or copy CSV</summary>
      <textarea aria-label="Report CSV" readOnly value={csv} rows={6} style={{ width: "100%" }}
        onFocus={event => event.currentTarget.select()} />
    </details>
  </>;
}
