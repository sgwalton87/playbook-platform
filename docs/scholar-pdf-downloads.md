# Scholar downloads

Students use PDF buttons on /record for the saved summary, filtered achievements or full Scholar Record. The authenticated full export endpoint still transports JSON to the browser. The PDF is generated on demand on the device using the installed renderer. It contains selected presentation fields only. No public URL, underlying source IDs, proof attachments or private reflections are added. Student-entered text can itself contain sensitive information. Review before sharing. These copies cannot be remotely revoked.

Run npm test -- tests/unit/application-workspace and node tests/fixtures/scholar-pdf-check.mjs /tmp from the project root with Chromium and Poppler installed. The latter uses real browser components and fictional inputs, checks all 101 filtered titles and inspects PDF text for private fields. The profile recovery acceptance test separately requires an authorized isolated Supabase instance. Check non-Latin glyph coverage before wider rollout. The initial template uses standard Helvetica.

Rollback by reverting the download components, printer and tests together. There is no database migration.

## Preview before release

The shared dialog shows readable sections before saving or printing. Save PDF downloads the generated file. Open PDF displays the original page layout where supported. Print uses just the formatted preview. Close and Escape discard the local URL. The dialog cannot recall a saved or printed copy. Browser and embedded-preview restrictions may block saving or printing. Test directly in a browser as well as in the embedded experience.

The transcript page offers an unofficial academic summary and a separate learning export. The latter requests the private learning endpoint with the expected account ID and validates the response before formatting A–G progress, credentials and badges. The résumé and career goal previews use local draft fields. No preview uploads these documents to a remote viewer. Test the full record, achievements, story, learning record, goal, résumé and transcript with tests/fixtures/scholar-pdf-check.mjs. Its data is fictional. It does not certify a signed-in production session.
