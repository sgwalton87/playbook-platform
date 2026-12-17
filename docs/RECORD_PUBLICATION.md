# Digital Scholar Record publication

Owner: Playbook OS Engineering and Privacy
Last updated: 17 December 2026
Related: [Database](DATABASE.md), [Architecture](ARCHITECTURE.md)

Owner preview loads current eligible values and creates no share. A separate confirmation names the exact values and public audience. The database compares the confirmation with current source values before writing it. Publishing a revised selection withdraws the previous link, including when the Scholar removes a field. Withdrawal is idempotent. The signed-out HTTP route and anonymous database RPC return only current selected eligible values. Links are opaque, unlisted and excluded from indexing. The HTTP response prohibits caching and embeds no external resources.

Three RLS-enabled tables in the private schema store trusted eligibility decisions, reviewed public field facts and consented shares. The active-share index and Scholar row lock serialize publication and withdrawal. App roles can use only the narrow RPCs. They cannot write eligibility decisions or reviewed facts. The schema does not establish a writer or infer authority from a self-reported birth date. A trusted workflow must record and revoke decision IDs and reviewed fact IDs. Use fresh IDs for replacements and revoke before replacing. It must confirm eligible age and any required guardian consent, validate designated public labels against their actual source, and revoke the facts on source withdrawal or change. Facts and decisions expire. No grants or production facts are included.

The existing public-profile consent is an additional identity gate. Display names are distinct reviewed values; private legal names are not copied. Service hours match the source's current verified volunteer aggregate, including zero. Sport and position use the approved controlled vocabulary. Never populate the fact tables with raw private titles or descriptions. Before enabling a trusted writer, verify that it checks current source entitlements and propagates restricted, changed or revoked source state.
