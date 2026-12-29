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
- **Progress dashboard** — remaining time, completion percentage, daily and weekly totals, lifetime playback and study time, next milestone, seven-day activity chart and estimated completion date.
- **Session history** — automatically capture the video title, source, session timestamps and recorded duration. BetterMelon sessions are grouped by anime by default, with cumulative playback and study totals and expandable episode sessions. Switch to the date view, or add, edit and delete entries manually.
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

Settings also include the **study pause idle limit** (1–30 minutes, default 5) and the option to reset the counter's position.

## Data and backups

All session data and settings are stored using the userscript manager's storage. Recorded sessions include title, source, video URL, date, start/end timestamps and separate playback/study durations.

From the dashboard:

- **Export JSON** — save a backup of your sessions and current goal.
- **Export CSV** — export session records for analysis in spreadsheets.
- **Import JSON** — restore or merge compatible backups, skipping existing session IDs. The currently configured goal is retained.
- **Add entry / Edit / Delete** — correct records or log immersion manually.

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
node test.cjs
```

The tests exercise playback/study timing, Migaku gating, hidden tabs, buffering, navigation, persistence, counter input isolation, the configurable goal, midnight rollover, multi-tab conflicts, BetterMelon episode title extraction and anime history grouping using simulated DOM and storage. These are not live compatibility tests.

Before relying on a new version, test it on a supported video with Migaku enabled, independently pause/resume the counter, switch tabs, reload, enter/exit fullscreen, and check that your saved totals and backups are correct.

## Limitations

- Migaku detection depends on its visible interface elements, not an official integration API. Updates to Migaku or the video player may require a corresponding userscript update.
- A hidden or inaccessible Migaku interface may cause tracking to stop even when the extension is installed.
- Cross-origin embedded players and certain native fullscreen player layouts are not accessible to the overlay.
- Idle detection and playback detection are approximate; the script cannot tell whether you are actively paying attention to the content.
- Completion forecasts are estimates based on recent recorded activity, not predictions of language proficiency.
- Other streaming services (including Netflix) and mobile browsers are not supported by this version.
- Cross-tab coordination and conflict detection are best effort, not transactional storage. When editing history, pause tracking in other tabs first.

## Related project

[**Migaku Word Exporter**](https://github.com/TomBeckett/migaku-word-exporter) exports your filtered known vocabulary to a text file so you can measure vocabulary growth alongside immersion time.

## Changes and licence

See [CHANGELOG.md](./CHANGELOG.md) for version history. Distributed under the [MIT License](./LICENSE).

Immersion Tracker is an independent project and is not affiliated with or endorsed by Migaku, YouTube or BetterMelon.
