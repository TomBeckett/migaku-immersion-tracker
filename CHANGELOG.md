# Changelog

## 1.3.1 — 2026-12-29

- Detect BetterMelon anime names and episode numbers from the episode card or player timeline instead of the generic browser tab title.
- Group session history by anime, showing cumulative playback and study time and expandable individual episode sessions; retain the date view as an option.
- Match legacy unnamed sessions to positively identified series IDs in the history display without modifying saved records or backup formats.
- Add synthetic regression tests for title detection, grouping and expansion.

## 1.3.0 — 2026-12-29

- Renamed the installable file to `migaku-immersion-tracker.user.js` and added explicit installation, update and support URLs.
- Added a dedicated dashboard button while retaining the counter's independent pause/resume, drag and right-click controls.
- Limited BetterMelon detection to watch pages and reduced repeated open-shadow-root discovery.
- Added best-effort protection against stale active sessions overwriting cross-tab edits or deletions.
- Retained the existing storage keys and public userscript identity; documented migration from previous personal installations.
- Added synthetic regression tests, refreshed documentation with labelled UI mockups and the MIT licence.

## 1.2.0

- Configurable lifetime immersion goal, local session history and CSV/JSON backup tools.
- Active Migaku control detection, video overlay and configurable study pause handling.
