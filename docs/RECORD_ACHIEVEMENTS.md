# My saved achievements

This contributes to ARCH-02, CSR-04 and CSR-06. An onboarded learner can search the achievements attached to their active records on /record. After creation, the list refreshes. The browser fetches ordered pages with the learner session. The search runs locally and the download includes all current matches even when only five are displayed.

The version 1 JSON file includes the achievement source ID, title, category, description and save time. Users can enter private content in descriptions. Review downloads before sharing. No evidence rows, private notes, verification status, profile ID or relationship information are included. This is a personal snapshot and conveys no verification. A failed page prevents partial exports. Concurrent changes may require reloading.

Run npm test -- saved-achievements for the component and API tests. The isolated Scholar test seeds 102 eligible entries plus an unrelated entry and a deleted entry. It filters to 101 titles and parses the actual downloaded file. No new database objects or changes to write permissions are required.
