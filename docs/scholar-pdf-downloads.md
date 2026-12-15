# Scholar downloads

Students use PDF buttons on /record for the saved summary, filtered achievements or full Scholar Record. The authenticated full export endpoint still transports JSON to the browser. The PDF is generated on demand on the device using the installed renderer. It contains selected presentation fields only. No public URL, underlying source IDs, proof attachments or private reflections are added. Student-entered text can itself contain sensitive information. Review before sharing. These copies cannot be remotely revoked.

Run npm test -- tests/unit/application-workspace and node tests/fixtures/scholar-pdf-check.mjs /tmp from the project root with Chromium and Poppler installed. The latter uses real browser components and fictional inputs, checks all 101 filtered titles and inspects PDF text for private fields. The profile recovery acceptance test separately requires an authorized isolated Supabase instance. Check non-Latin glyph coverage before wider rollout. The initial template uses standard Helvetica.

Rollback by reverting the download components, printer and tests together. There is no database migration.
