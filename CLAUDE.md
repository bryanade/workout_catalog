# Workout Catalog

- Vanilla JS ES modules, no build step, no dependencies. `js/model.js` is pure logic (unit tested); `js/store.js` is data access over IndexedDB (`js/db.js`); `js/views/*` are screens.
- Every release: bump `VERSION` in `sw.js` and `APP_VERSION` in `js/views/settings.js`; add any new file to `ASSETS` in `sw.js`.
- Never commit personal data (programs, logs, backups). This repo is public.
- Units are pounds. Empty or skipped sets are stored as `skipped`, never as zeros.
- History is per slot (program + workout + slot + actual exercise). Slot ids must survive program edits.
- Run `npm test` before pushing.
- Sync (`js/sync.js`, pure helpers in `js/merge.js`): last-write-wins per row by `updatedAt`, deletions are tombstones. Sync state lives in localStorage and must never be written to the synced stores.
