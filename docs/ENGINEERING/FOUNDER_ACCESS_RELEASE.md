# Founder and Studio access verification

Playbook Engineering · December 22, 2026

This release carries the active operator checks from [#551](https://github.com/sgwalton87/playbook-platform/pull/551) onto the [compatible preview](https://github.com/sgwalton87/playbook-platform/commit/3ad14ad07d69455b9ef30e7961708543bd6f783d). It preserves the existing Studio status and report exports. No new permissions, migrations or financial operations are included.

## Verification

The [isolated browser test](../../tests/acceptance/profile-recovery-roundtrip.spec.ts) uses the existing localhost operator. It checks Founder access and the verification queue before revocation and tests Founder, Studio and the queue again afterwards. The guarantee applies on the next server request. Never run the fixture on a hosted project.

On the approved preview, use an existing authorized account. Confirm the Founder Command Center, open Morning Review and compare the build reference with the preview commit. If the snapshot is missing or expired, check that approval and PDF controls are absent. Choose Refresh and prepare PDF. Confirm a newer check time and open the prepared PDF. A failed retry must leave export links unavailable. The retry uses a separate one-minute public cache and repeats both active operator checks. Record only the build, time, role class and outcome. A fresh report alone does not establish recovery. Do not revoke a live operator to test this.

The [server tests](../../tests/unit/morning-review/page.test.ts) simulate a failed upstream read. The [display tests](../../tests/unit/morning-review/snapshot.test.tsx) cover old and replacement reports. Keep these results separate from hosted observations. If a preview fails, stop using it and keep production unchanged. The prior preview omits the active-profile fix and must not be promoted as a fallback.

## Mobile report check

Morning Review links directly to Founder Command Center. With a fresh report, choose Prepare summary PDF, then Open PDF or save the file. Expiry removes the links. Check each of the three fictional workshop illustrations. The [mobile tests](../../tests/unit/morning-review/mobile-report.test.tsx) check the image files and link lifecycle. The file fixture does not validate iOS rendering.
