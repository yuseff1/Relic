# 00 · Trust the save

[Sequence](README.md) · [Build loop](LOOP.md) · [Shared contracts](ENGINEERING.md)

Ship the smallest reliable capture-to-reopen path. The current Pinterest card is the reference failure. Separately prove that editing one item does work proportional to the change.

## Interaction

Paste a numeric pin URL anywhere outside a text field. Give immediate pending feedback, then “Link saved” after commit. Use “Pinterest pin” with the host and a short identifying suffix until real metadata exists. A file drop on this item offers “Attach preview”. Preserve the original URL and mark the preview separately. Do not fetch a private page by default. Preserve focus and camera. Failed persistence leaves a retryable draft.

## Implementation order

1. Reproduce in a disposable browser profile. Capture a v1 backup with two workspaces and a shared asset. Inspect App.tsx commitMutation, undo/redo, handleCaptureUrl, file ingestion, storage.ts and history.ts. Trace when itemsRef and history change relative to transaction completion. Write a failing race test before the fix.
2. Introduce a change set with expected workspace revision, puts, removed IDs and new blobs. Validate ownership and revision inside one IndexedDB readwrite transaction. Prepare hashes and media outside it. Increment revision in the same commit. Queue by workspace, keep optimistic inputs separate from the last committed projection, and reject stale edits with recovery. Rebase or cancel dependent edits on failure. Never let a delayed completion write into a newly active workspace.
3. Replace whole-list history for routine mutations with reversible changes for touched records. Preserve the current 80-entry limit and redo semantics. Track asset reachability across undo and live references. Defer destructive cleanup until verified. Keep bulk replace for explicit restore only.
4. Save media, URL, label and preview status independently. An accessible image file is local once stored. A URL stays linked even with a thumbnail. Add a user-triggered browser capture path as a separate increment after the core passes. Prefer activeTab and explicit selection, strip extraneous page fields, verify recipient origin and workspace, and keep a retry queue until a durable acknowledgement. Test on a real extension host. Never request ambient clipboard access.
5. Keep database identity stable. Handle older open tabs and blocked upgrades. Validate backup format before applying. Test rollback by restoring to a separate profile. No global migration of user files during development.

## Acceptance tests

- Save 50 distinct items, repeat one file twice, fail write 17, then retry. Assert all intended items exactly once under the chosen duplicate policy, correct assets and no false success. Race two tabs against one revision. One must detect conflict.
- Fail undo, retry, redo, switch workspace mid-save and reload. Compare committed IDs, geometry, byte hashes and history state. Demo changes must never enter Library.
- Import the v1 backup into a clean profile. Export and restore again. Compare content, provenance and camera, excluding volatile export metadata.
- Instrument object-store writes for a one-item move at 100 and 10,000 items. Expect one changed reference plus constant metadata, no rewritten unrelated records. Report memory and elapsed time separately.
- Test the numeric pin, denied fetch, detached preview, offline reload and unavailable origin. Only label content archived when original bytes can be reopened offline.

## Release boundary

Deliver transaction safety and truthful previews first. Track extension verification separately. Do not block 01 on browser distribution. If the client cannot acquire a preview, surface that limitation. Never route arbitrary URLs to a public proxy.

## Engineering references

- [IndexedDB transactions](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction) — Use transaction completion for acknowledgement and document browser durability limits.
- [Storage limits](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) — Quota refusal and eviction need explicit handling and backups.
- [Chrome activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab) — Prefer one deliberate action with scoped page access.
- [IndexedDB versioning](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Using_IndexedDB) — Plan schema changes and multi-tab handling.
