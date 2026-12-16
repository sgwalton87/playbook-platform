# Campaign access in the disposable returning session

15 December 2026 · Owner — Access Control

Extend the [record permission checks](record-permission-parity.md) after the Brand Partner returns to the app. The [test helper](../../tests/acceptance/helpers/assertCampaignPermissions.ts) uses the existing isolated browser session for both campaign requests and the Supabase client under row security. It reuses the signup journey's synthetic verification submission. A separate local fixture identity, placeholder image and explicitly synthetic registry result exercise database constraints only. They cannot establish a real registry review or an organizational approval.

The [existing isolated workflow](../../.github/workflows/profile-recovery-isolated.yml) runs only against a disposable database and local app. Check the per-role result and campaign parity log. Confirm pending denial, approved draft visibility, permitted writes, owner binding, withdrawal of each scope and status, restoration without login, final denial and unchanged row counts on denial. Privileged access is limited to preparing synthetic state, toggling fixture permissions and verifying persisted rows. The workflow destroys the temporary stack including retained test artifacts.

This complements the [in-flight read test](campaign-access-checks.md). It does not establish atomic access, every partner resource, production results, independent sign-off or mission completion. Revert only this test addition and its documentation for rollback. No live migration, role grant or application change is required.
