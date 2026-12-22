# Partner profile on mobile

Playbook Engineering · December 22, 2026

Keep the [organization form](../../app/brand-partner-os/organization/page.tsx) usable without horizontal scrolling. The profile key wraps inside its card. Form columns shrink below 340 pixels and contact fields stay inside the card.

Check at 320, 390, 430 and 1024 CSS pixels with a long fictional key, a logo and filled contact fields. Verify that the Save button stays visible and the page does not scroll sideways. The [disposable signup test](../../tests/acceptance/role-signup-email-verification.spec.ts) checks the draft controls at the two smallest widths. Run signup tests only on isolated localhost. Never submit a live profile for layout testing.

The shared mobile header lets actions wrap when space is limited. Check the role name, notification indicator, avatar and Sign out with and without Reviews.
