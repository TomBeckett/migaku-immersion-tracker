# Migaku Immersion Tracker

A lightweight, unofficial browser userscript for tracking language immersion on video websites. It automatically records time spent watching and actively studying, keeps a local session history, and counts down towards a configurable immersion goal.

Immersion Tracker works alongside **Migaku**. Automatic tracking only starts when the script detects that Migaku's video-learning interface is active on the page.

## Preview

![Immersion Tracker screenshot showing the dashboard button, elapsed session timer and independent pause or resume control](./images/tracker-overlay-screenshot.webp)

<details>
<summary>Dashboard and session history previews</summary>

![Immersion Tracker dashboard preview showing a configurable goal, progress and activity chart](./images/tracker-dashboard-mockup.png)

![Session history preview showing a 40-minute entry with 20 minutes of playback and 20 minutes of study](./images/tracker-history-mockup.png)

</details>

## Features

- **Automatic session tracking** — start watching and let the timer record your immersion.
- **Playback and study time** — distinguish time spent playing a video from time spent paused to look up vocabulary or study subtitles.
- **Minimal video overlay** — an elapsed session timer with independent pause/resume, drag-to-reposition and a dedicated dashboard button (right-click also works).
- **Configurable goal** — set a lifetime immersion target in hours (default: 1,400). Change the goal without resetting your history.
- **Daily target** — aim for a configurable number of minutes of combined playback and study each day (default: 60). See today’s remaining time and progress at a glance.
- **Progress dashboard** — lifetime countdown, completion percentage, weekly total, lifetime playback and study time, next milestone, a seven-day stacked activity chart with daily targets met, and estimated completion date.
- **Session history** — automatically capture the video title, source, session timestamps and recorded duration. BetterMelon sessions are grouped by anime and YouTube sessions by channel by default, with cumulative playback and study totals. Repeat sessions for the same identifiable episode or YouTube video on the same day appear as one combined row. Switch to the date view, search for anime, channels or video titles, filter by source or date, or add, edit and delete entries manually.
- **Anime cover and rating** — automatically look up MyAnimeList cover art, score, vote count, release year, status, genres, studios, episode count and duration (can be disabled) through [Tenrai](https://tenrai.org/), with a local cache and a BetterMelon episode thumbnail as fallback.
- **Learning details** — capture BetterMelon episode difficulty, word counts, and speech statistics when exposed by the current watch page.
- **Idle and background protection** — stop counting during inactive study pauses, hidden tabs, recognised YouTube advertisements and detected buffering. Best-effort coordination reduces double counting across tabs. Tracking pauses if another tab edits or deletes the current saved session.
- **Import and export** — export JSON backups or CSV for spreadsheet analysis; restore or merge JSON backups without duplicating existing session IDs.
- **Local storage** — no Immersion Tracker account, backend or telemetry. No build step or external JavaScript dependencies.

## Supported websites

| Website | Tracking |
| --- | --- |
| YouTube | Automatic when Migaku is active on a supported video page |
| BetterMelon | Automatic when Migaku is active and the video player can be detected |

Migaku must already work on the relevant page. Immersion Tracker does not activate Migaku, provide subtitles, or determine the language being watched.

BetterMelon titles are read from the episode card and player timeline when available. Previously recorded generic titles can be grouped with a subsequently identified anime when the saved BetterMelon series ID matches; this affects the history display only, not the stored entries or exports. If no match can be established, the entries are shown as unidentified anime.

YouTube channel names and links are read from the active watch-page owner or matching Shorts renderer. The history shows separate channel groups, each with the number of tracked videos and per-day video rows. Earlier entries without a channel are matched only when the same video ID is identified in a recorded session or the currently open video. Otherwise they remain in **YouTube — unidentified channel**. No YouTube API or additional network requests are used; unusual or changed YouTube layouts may not expose the required owner metadata.

## Requirements

- A desktop browser that supports both the [Migaku browser extension](https://migaku.com/) and [Violentmonkey](https://violentmonkey.github.io/).
- Migaku installed and enabled on the video pages you want to track.
- Violentmonkey installed and permitted to run userscripts on those websites.

Chrome or a compatible Chromium-based desktop browser is recommended. Other browser/userscript manager combinations have not been verified.

## Installation

**[Install Migaku Immersion Tracker in Violentmonkey](https://raw.githubusercontent.com/TomBeckett/migaku-immersion-tracker/main/migaku-immersion-tracker.user.js)**

The direct installation link is also the userscript's update source. Review the script and requested permissions before installing.


### Install from GitHub

1. Install [Violentmonkey](https://violentmonkey.github.io/) if you do not already have it.
2. Install Migaku and ensure it is working in your browser.
3. Open [`migaku-immersion-tracker.user.js`](./migaku-immersion-tracker.user.js) in this repository.
4. Click **Raw** to open the userscript source directly.
5. When Violentmonkey displays the installation confirmation, review the permissions and click **Install**.
6. Open or refresh a supported video page, enable Migaku and begin playback.

A small timer should appear near the top-right of the video.

### Manual installation

If opening the raw file does not trigger the installation prompt:

1. Open [`migaku-immersion-tracker.user.js`](./migaku-immersion-tracker.user.js) and copy the entire source, including its metadata block at the top.
2. Open the Violentmonkey menu and create a new script using the **+** button.
3. Replace the generated template with the copied source.
4. Save the script (`Ctrl+S` or `Cmd+S`) and ensure it is enabled.
5. Refresh the video page.

If updating an existing installation, first export a JSON backup. Replace the existing script or update it through Violentmonkey rather than running two copies.

**Legacy Project 1400 / personal installations:** some earlier copies use the namespace `project1400.local` rather than the public namespace `migaku-export`. The same storage keys are retained in this release, but userscript managers may treat a different name or namespace as a separate script. To migrate safely, export JSON from the old dashboard, disable the old script, install this version, then import the backup. Set your goal again if necessary; imports keep the current goal. Keep the old backup until you have verified your totals.

## Usage

The overlay displays the elapsed time for your current immersion session, not the video's playback timestamp.

| Action | Result |
| --- | --- |
| Start the video with Migaku active | Automatically start tracking |
| Pause the video to study | Continue counting eligible study time |
| Left-click the timer | Pause or resume immersion tracking independently of playback |
| Drag the timer | Move the overlay |
| Click the adjacent **⋯** button or right-click the timer | Open the dashboard |
| Open the Violentmonkey menu | Access **Immersion Tracker — Dashboard**, **Pause / resume** or **Diagnostics** |

### What counts as immersion?

The tracker records **actual elapsed time**, not the nominal length of the video. For example:

| Activity | Recorded duration |
| --- | ---: |
| Watching an episode | 20 minutes |
| Pausing to look up words and study subtitles | 20 minutes |
| **Total immersion** | **40 minutes** |

Both categories count towards the goal. The tracker requires actual Migaku video controls to remain active; it does not detect the language or whether you are paying attention. Study pauses are subject to the idle limit, and clicking the timer can stop all recording when you take a break.

Automatic time requires a visible video tab and detected active Migaku controls. Switching tabs, disabling Migaku, or manually pausing the tracker stops automatic recording. Playing at 2× speed counts the time actually spent watching, and rewatches count as additional immersion.

### Configure your goal

1. Click the adjacent **⋯** button or right-click the timer to open the dashboard.
2. Expand **Settings**.
3. Enter an **Immersion goal** between 1 and 100,000 whole hours.
4. Click **Save**.

The remaining time, completion percentage, milestones and projected completion date update immediately. Recorded immersion is preserved even when the goal changes.

The separate **Daily immersion target** setting accepts 0–1,440 whole minutes (default: 60). Click **Save** next to that setting to change it; enter 0 to disable the daily goal. Playback and eligible paused study both count. The seven-day chart shows each day’s split and compares it to your currently configured target. Every new day starts at zero; missed time is never carried forward.

### Find past sessions

Search for an anime, YouTube channel or individual video/episode title. Combine search with a source filter and a time range (today, last 7 days, last 30 days or all time), in either history grouping mode. Matches include every constituent record of a merged daily row. Filters affect history only, not the lifetime countdown, daily progress, charts or backup contents. Use **Clear** to reset them.

Settings also include the **study pause idle limit** (1–30 minutes, default 5) and the option to reset the counter's position.

### Anime artwork and rating

**MyAnimeList artwork and details** is enabled by default for new installations and users without a saved preference. You can turn it off under Settings; an existing saved opt-out is respected. The script searches the public, unofficial Tenrai API using only identified anime titles (no account credentials, URLs, viewing durations or history timestamps). Tenrai provides MAL catalogue data and requires no API key for public searches. It replaces the retired Jikan public API; prior successful matches are retained but stale lookup failures are ignored. Tenrai receives the searched title and normal request metadata (including IP address); see its [privacy policy](https://tenrai.org/privacy). Matching is conservative; ambiguous or unavailable results are left blank. Successful results are cached for 30 days. Older cached cover/score entries are refreshed automatically to populate the additional fields, retaining the existing artwork and score if the refresh fails. Missing matches are retried after 24 hours; temporary failures after five minutes. The dashboard identifies connection errors, HTTP errors, malformed responses and unmatched titles, and offers a Retry button for failed lookups. Rate limits pause the whole lookup queue for at least one minute (or the API’s Retry-After period if longer). Artwork is loaded from MAL's image CDN without a referrer. Disabling the option stops new lookups and hides the MAL artwork and rating. The userscript requests permission to contact `api.tenrai.org` for this feature. If the dashboard reports that the userscript request permission is unavailable, check the script’s permissions in Violentmonkey and reload the video page. If MAL is unreachable, the tracker and BetterMelon learning details continue to work normally.

BetterMelon's episode card supplies the learning difficulty, word counts and speech statistics independently of the MAL score. The anime header shows the available MAL catalogue information, the distinct episodes you tracked (not necessarily completed), and difficulty and speech statistics for an identified episode. Those learning fields are captured when available while tracking; if you revisit a tracked episode, the dashboard can also display its currently available metrics without rewriting your old sessions. Unrecorded statistics are explicitly marked as unavailable. BetterMelon's existing same-site episode thumbnail may be displayed even when MAL lookups are disabled.

## Data and backups

Session data and settings are stored using the userscript manager's storage. Recorded sessions include title, source, video URL, date, start/end timestamps, separate playback/study durations, optional BetterMelon episode details, and YouTube channel name/URL when available. Optional MAL metadata is cached separately, not included in session backups.

From the dashboard:

- **Export JSON** — save a backup of your sessions, lifetime goal and daily target.
- **Export CSV** — export session records for analysis in spreadsheets, including channel name and URL when captured.
- **Import JSON** — restore or merge compatible backups, skipping existing session IDs. The currently configured lifetime goal and daily target are retained.
- **Add entry / Edit / Delete** — correct records or log immersion manually. A merged daily row shows the sum of the matching records without rewriting them. Saving an edit to that row replaces those records with one combined entry; deleting it deletes all matching sessions after confirmation. Unchanged backups retain individual records.

Regular JSON backups are recommended, particularly before uninstalling the script, changing browser profiles or upgrading from the previous **Project 1400** name. Disabling or removing a userscript or browser profile may make its local history unavailable. Data is not automatically synced by Immersion Tracker.

## Troubleshooting

| Problem | What to check |
| --- | --- |
| No overlay appears | Make sure the script is enabled, Violentmonkey has permission to run on the website, and the page has been refreshed. |
| The counter says `Migaku off` | Enable Migaku on the video page and make sure its video-learning controls are active. Manual clicks cannot bypass this requirement. |
| The counter says `No video` | Wait for the video to load or refresh the page. Some embedded players cannot be accessed by a top-level userscript. |
| Tracking stops during a study pause | Check the study idle limit or click the timer to resume if you are still studying. |
| Tracking is active in another tab | Pause or close the other tracking session. |
| Entry changed in another tab | Your session was edited or deleted elsewhere. Review the history, then click the counter to start a new session. |
| A click interferes with the video | Check that you are using the current script version and that only one copy is enabled. |

If the problem persists, open the Violentmonkey menu and select **Immersion Tracker — Diagnostics**. Include the diagnostic output, browser version, Violentmonkey version and a description of the problem when reporting an issue. Do not post a private JSON session backup publicly.

## Testing

Run the dependency-free synthetic regression suite with Node.js 20 or later:

```sh
node --check migaku-immersion-tracker.user.js
node --test test.cjs
```

Tests use Node's built-in test runner, independently arranged fixtures and explicit Arrange–Act–Assert sections. `test-fixture.cjs` contains the simulated DOM, clock, storage and request doubles; `test.cjs` contains named behavioural tests grouped by feature. Coverage includes timing, Migaku gating, video navigation, overlay interaction, settings, cross-tab conflicts, title/episode metadata, daily merging, YouTube channel detection and grouping, daily targets, seven-day consistency, history filtering, and optional MAL lookup, matching, caching and error handling. They are synthetic regressions, not live browser or remote API compatibility tests.

Before relying on a new version, test it on a supported video with Migaku enabled, independently pause/resume the counter, switch tabs, reload, enter/exit fullscreen, and check that your saved totals and backups are correct.

## Limitations

- Migaku detection depends on its visible interface elements, not an official integration API. Updates to Migaku or the video player may require a corresponding userscript update.
- A hidden or inaccessible Migaku interface may cause tracking to stop even when the extension is installed.
- Cross-origin embedded players and certain native fullscreen player layouts are not accessible to the overlay.
- Idle detection and playback detection are approximate; the script cannot tell whether you are actively paying attention to the content.
- Completion forecasts are estimates based on recent recorded activity, not predictions of language proficiency.
- Other streaming services (including Netflix) and mobile browsers are not supported by this version.
- Metadata depends on BetterMelon's exposed episode card and Tenrai availability. MAL scores are community ratings, not language-learning difficulty. Missing or ambiguous lookup results are not guessed.
- Cross-tab coordination and conflict detection are best effort, not transactional storage. When editing history, pause tracking in other tabs first.

## Related project

[**Migaku Word Exporter**](https://github.com/TomBeckett/migaku-word-exporter) exports your filtered known vocabulary to a text file so you can measure vocabulary growth alongside immersion time.

## Changes and licence

See [CHANGELOG.md](./CHANGELOG.md) for version history. Distributed under the [MIT License](./LICENSE).

Immersion Tracker is an independent project and is not affiliated with or endorsed by Migaku, YouTube or BetterMelon.
