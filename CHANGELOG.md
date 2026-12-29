# Changelog

## 1.3.7 — 2026-12-29

- Add a configurable daily immersion target (60 minutes by default; 0 disables it), with a playback/study breakdown and remaining time.
- Show a stacked seven-day activity chart with active days, daily targets met and target markers.
- Search and filter session history by anime, episode, YouTube channel, video title, source and date range without changing lifetime totals or exports.
- Keep combined daily rows intact when filtering and retain current targets on backup import.
- Extend the isolated Arrange–Act–Assert regression suite for daily targets, midnight rollover, weekly consistency and history filters.

## 1.3.6 — 2026-12-29

- Group YouTube history by detected channel, retaining separate videos and merged daily rows, channel links, and cumulative playback and study totals.
- Capture owner metadata from the current video DOM, retry after page hydration, and avoid attributing stale owner metadata from a different video.
- Match legacy channel-less sessions by exact video ID when available, retaining unidentified sessions otherwise.
- Preserve channel metadata in combined-row edits and JSON/CSV exports and validate it on import.

## 1.3.5 — 2026-12-29

- Expand the anime header with larger artwork, two-decimal MAL score, vote count, year, format, airing status, genres, studios, duration and catalogue episode totals when available.
- Show available BetterMelon difficulty, word counts and speech statistics for the relevant episode, including live data from a revisited tracked episode without rewriting old sessions.
- Refresh older cover/score-only cache records automatically and retain their metadata on refresh failures.

## 1.3.4 — 2026-12-29

- Replace the discontinued Jikan public API with the compatible Tenrai public API for MAL cover art and ratings.
- Retain successful MAL cache entries but invalidate old provider failures and rate-limit state.
- Limit the userscript’s cross-origin request permission to the new provider and document the change.

## 1.3.3 — 2026-12-29

- Enable MyAnimeList artwork and rating by default while respecting a saved opt-out.
- Improve Jikan response handling, discard legacy negative cache entries, and show specific lookup errors with a Retry action.
- Retry transient failures after five minutes, even when history is static, and respect API rate limits across tabs.
- Add regression tests for defaults, migration, request parsing, retries and rate-limit handling.

## 1.3.2 — 2026-12-29

- Add optional MyAnimeList cover art and rating via Jikan, with exact-title matching, privacy-conscious requests, caching and error backoff.
- Capture BetterMelon episode difficulty, word counts and speech metrics with an episode-thumbnail fallback when available.
- Combine repeat sessions of the same episode or YouTube video on the same day into one history row with cumulative time and combined edit/delete controls.
- Preserve existing session data and backward-compatible JSON backups with optional episode metadata.
- Refactor tests into named, isolated Arrange–Act–Assert cases with a separate browser/storage fixture and Node's built-in test runner.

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
