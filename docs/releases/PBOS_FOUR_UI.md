# Playbook student tools release

Playbook OS Engineering · December 14, 2026

## Scope

This candidate combines four PBOS feature drafts on the last observed production source, cb20dbbf75a875f6fb770d6228d272e75ad43ed0. Its branch excludes automatic previews. The GitHub merge into main and a production deployment are separate operations. Deploy only the reviewed release commit after approval and cost verification. The main branch contains additional changes that are outside this release.

| Source | Screen | What to verify |
| --- | --- | --- |
| [328](https://github.com/sgwalton87/playbook-platform/pull/328) | /intelligence-platform | Accept two recommendations and undo one independently. Reload clears choices. |
| [329](https://github.com/sgwalton87/playbook-platform/pull/329) | /scholarships | Open the safety checklist. Toggle individual sponsor, fee and privacy checks. |
| [331](https://github.com/sgwalton87/playbook-platform/pull/331) | /mentor-connect | Expand Check Mentor Fit. Toggle goals, expertise and availability independently. |
| [332](https://github.com/sgwalton87/playbook-platform/pull/332) | /intelligence-platform | Change scenarios. The expanded explanation follows the existing estimate. |

## Limits and verification

No database migrations, environment changes, new accounts or external writes. The recommendations use existing fixed inputs. The panels do not certify listings, assess mentors or confirm awards. Checkboxes are local browser controls. See the [release process](../RELEASE_PROCESS.md).

Run npm ci, npm run lint, npm test and npm run build. Verify both keyboard and pointer interactions. Before promotion, confirm production environment, monitoring ownership, release SHA and current domain target. After promotion, repeat the table checks on the live domain and inspect runtime errors. If behavior regresses, restore the previous verified production deployment. The observed rollback ID was dpl_EUo8nRCbvDx58ywwJdRxcBGiVdEC. Recheck it at release time.
