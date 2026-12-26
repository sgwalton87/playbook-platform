import RecordDownload from "./RecordDownload";
import styles from "./SaveMenu.module.css";

export default function SaveMenu({owner,learning=false}:{owner:string;learning?:boolean}) {
  return <details id={learning ? undefined : "dsr-unofficial"} className={styles.actions}>
    <summary>{learning ? "Save or print" : "Send or save an unofficial DSR"}</summary>
    <form action={learning ? "/api/record/transcript" : "/api/record/export"} method="post">
      <input type="hidden" name="owner" value={owner} />
      <button name="mode" value="inline" type="submit">
        {learning ? "Open PDF to print or share" : "Open unofficial PDF to send"}
        <small>{learning ? "On iPhone, tap Share, then Save to Files or Print." :
          "Review the PDF first. Tap Share to choose Mail or Messages. Sent copies can’t be recalled."}</small>
      </button>
      <button name="mode" value="attachment" type="submit">
        Download PDF
        <small>Save an unofficial copy of your {learning ? "transcript" : "Digital Scholar Record™"}.</small>
      </button>
    </form>
    <RecordDownload owner={owner} learning={learning}/>
  </details>;
}
