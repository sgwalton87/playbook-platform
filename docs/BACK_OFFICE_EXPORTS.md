# Saving Back Office reports

**Purpose** Help an authorized operator save and verify a report on a phone or computer.

**Owners** Playbook Operations and Engineering

**Last updated** December 21, 2026

## Choose the report

- **Analytics & reports** — Open **View reports** on the Executive overview. Check the totals, search and page before selecting **Download totals and displayed roles (CSV)**. The file contains summary metrics and up to 25 role rows from the current page. Use **View or copy CSV** to select the text if downloads are blocked. Paste only into an approved private destination.
- **Morning review** — Select **Prepare summary PDF** on a fresh report. Wait for **Download morning summary (PDF)**. The file includes the check time, available run counts, draft count and displayed change numbers, short commits and statuses. Refresh an expired report first. **Print full page** opens the browser print dialog for a longer view. Expand any details you need before printing.
- **Inspect latest run** opens GitHub. A successful run can have no artifacts. The Mission Atlas file picker imports a private snapshot and does not create an export.

Role totals follow the stored labels. For example, add the counts for `scholar_athlete` and `scholar-athlete` to get the Scholar-Athlete total when both rows are in view. The profile total already counts each account once.

If the Atlas has no valid server snapshot, use **Return to Morning Review**. A platform operator must verify the source and configure the server snapshot. No personal file is needed.

## Save on iPhone

1. If **Share or save to Files** appears, tap it, choose **Save to Files**, select a private folder and tap **Save**. Canceling or closing the sheet does not confirm a save.
2. If sharing is unavailable, use the download link. If the in-app browser does nothing, open the same approved page in Safari and repeat the export. Sign in yourself if asked.
3. Open Files and check the chosen folder or Downloads. Reopen `playbook-summary.csv` or `playbook-morning-review.pdf` and compare the contents with the on-screen report. If the file is missing, record the browser, time and control used. Leave private data out of the report.

Access changes cannot recall a file already saved or text already copied. Keep exports private. On an access error stop and recheck authorization before exporting again.

See the [release checklist](RELEASE_PROCESS.md#back-office-export-checklist) and [Back Office tracking](MASTER_CHECKLIST.md).
