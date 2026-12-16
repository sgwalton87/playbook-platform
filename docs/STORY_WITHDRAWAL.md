# Withdrawing story media

Playbook Engineering · 16 December 2026

The feed and profile composers put new story uploads into private image and video buckets. [The media handler](../app/api/social/media/%5Bid%5D/route.ts) rechecks the published post using the viewer session before each read or range request. Deletion denies future reads even if physical cleanup fails. Signed-out visitors retain access to visible public posts. Blocking applies to identified accounts.

Before release exercise the real storage provider with isolated synthetic fixtures. Check byte ranges, both directions of block, public visitors, moderation, deletion with failed cleanup and object removal. Inventory old public URLs and move legacy assets to private storage, update their posts, retire old objects and verify cache expiry before claiming withdrawal. Stale clients writing to legacy feed folders must refresh before uploading. Keep the private buckets closed on rollback. Do not restore public upload defaults.

History restoration and refocusing clear feed rows before the next read. Switching accounts resets the composer. A visible page without a new read does not receive an automatic recall. The profile gallery composer also uses private story objects. Legacy gallery photos retain their original visibility until migrated.
