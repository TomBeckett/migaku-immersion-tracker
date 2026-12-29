# Immersion Tracker

A lightweight browser userscript for tracking language immersion on video websites. It automatically records time spent watching and actively studying, keeps a local session history, and counts down towards a configurable immersion goal.

Immersion Tracker works alongside **Migaku**. Automatic tracking only starts when the script detects that Migaku's video-learning interface is active on the page.

## Features

- **Automatic session tracking** — start watching and let the timer record your immersion.
- **Playback and study time** — distinguish time spent playing a video from time spent paused to look up vocabulary or study subtitles.
- **Minimal video overlay** — an elapsed session timer with independent pause/resume, drag-to-reposition and right-click access to the dashboard.
- **Configurable goal** — set a lifetime immersion target in hours (default: 1,400). Change the goal without resetting your history.
- **Progress dashboard** — remaining time, completion percentage, daily and weekly totals, lifetime playback and study time, next milestone, seven-day activity chart and estimated completion date.
- **Session history** — automatically capture the video title, source, session timestamps and recorded duration. Add, edit or delete entries manually when needed.
- **Idle and background protection** — stop counting during inactive study pauses, hidden tabs, recognised YouTube advertisements and detected buffering. Best-effort coordination reduces double counting across tabs.
- **Import and export** — export JSON backups or CSV for spreadsheet analysis; restore or merge JSON backups without duplicating existing session IDs.
- **Local storage** — no Immersion Tracker account, backend or telemetry. No build step or external JavaScript dependencies.

## Supported websites

| Website | Tracking |
| --- | --- |
| YouTube | Automatic when Migaku is active on a supported video page |
| BetterMelon | Automatic when Migaku is active and the video player can be detected |

Migaku must already work on the relevant page. Immersion Tracker does not activate Migaku, provide subtitles, or determine the language being watched.

## Requirements

- A desktop browser that supports both the [Migaku browser extension](https://migaku.com/) and [Violentmonkey](https://violentmonkey.github.io/).
- Migaku installed and enabled on the video pages you want to track.
- Violentmonkey installed and permitted to run userscripts on those websites.

Chrome or a compatible Chromium-based desktop browser is recommended. Other browser/userscript manager combinations have not been verified.

## Installation

### Install from GitHub

1. Install [Violentmonkey](https://violentmonkey.github.io/) if you do not already have it.
2. Install Migaku and ensure it is working in your browser.
3. Open [`immersion-tracker.user.js`](./immersion-tracker.user.js) in this repository.
4. Click **Raw** to open the userscript source directly.
5. When Violentmonkey displays the installation confirmation, review the permissions and click **Install**.
6. Open or refresh a supported video page, enable Migaku and begin playback.

A small timer should appear near the top-right of the video.

### Manual installation

If opening the raw file does not trigger the installation prompt:

1. Open [`index.js`](./index.js) and copy the entire source, including its metadata block at the top.
2. Open the Violentmonkey menu and create a new script using the **+** button.
3. Replace the generated template with the copied source.
4. Save the script (`Ctrl+S` or `Cmd+S`) and ensure it is enabled.
5. Refresh the video page.

If updating an existing installation, edit that script rather than installing a second copy. Export a JSON backup before updating.

## Usage

The overlay displays the elapsed time for your current immersion session, not the video's playback timestamp.

| Action | Result |
| --- | --- |
| Start the video with Migaku active | Automatically start tracking |
| Pause the video to study | Continue counting eligible study time |
| Left-click the timer | Pause or resume immersion tracking independently of playback |
| Drag the timer | Move the overlay |
| Right-click the timer | Open the dashboard |
| Open the Violentmonkey menu | Access **Immersion Tracker — Dashboard**, **Pause / resume** or **Diagnostics** |

### What counts as immersion?

The tracker records **actual elapsed time**, not the nominal length of the video. For example:

| Activity | Recorded duration |
| --- | ---: |
| Watching an episode | 20 minutes |
| Pausing to look up words and study subtitles | 20 minutes |
| **Total immersion** | **40 minutes** |

Both categories count towards the goal. Study pauses are subject to the idle limit, and clicking the timer can stop all recording when you take a break.

Automatic time requires a visible video tab and detected active Migaku controls. Switching tabs, disabling Migaku, or manually pausing the tracker stops automatic recording. Playing at 2× speed counts the time actually spent watching, and rewatches count as additional immersion.

### Configure your goal

1. Right-click the timer to open the dashboard.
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
| A click interferes with the video | Check that you are using the current script version and that only one copy is enabled. |

If the problem persists, open the Violentmonkey menu and select **Immersion Tracker — Diagnostics**. Include the diagnostic output, browser version, Violentmonkey version and a description of the problem when reporting an issue. Do not post a private JSON session backup publicly.

## Limitations

- Migaku detection depends on its visible interface elements, not an official integration API. Updates to Migaku or the video player may require a corresponding userscript update.
- A hidden or inaccessible Migaku interface may cause tracking to stop even when the extension is installed.
- Cross-origin embedded players and certain native fullscreen player layouts are not accessible to the overlay.
- Idle detection and playback detection are approximate; the script cannot tell whether you are actively paying attention to the content.
- Completion forecasts are estimates based on recent recorded activity, not predictions of language proficiency.
- Other streaming services and mobile browsers are not supported by this version.

Immersion Tracker is an independent project and is not affiliated with or endorsed by Migaku, YouTube or BetterMelon.
