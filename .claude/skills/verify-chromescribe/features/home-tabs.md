---
name: home-tabs
journey: home-tabs
paths:
  - dashboard/public/index.html
  - dashboard/src/index.ts
  - dashboard/src/queue-lib.mjs
  - dashboard/schema.sql
---

# Home Shorts and TikToks tab

The home page splits the library into two format tabs: `Videos` holds long videos, articles and X posts, and `Shorts & TikToks` holds TikToks and YouTube Shorts. The active tab is remembered in the URL as `/?tab=shorts`, the tab buttons carry counts, and a search or channel filter with matches only in the other tab switches to it.

## Sub-features

- `tabs-split` marks TikToks and transcripts saved from a `/shorts/` link as shorts, and keeps them out of the `Videos` tab.
- `tabs-url` writes `?tab=shorts` when the Shorts and TikToks tab is chosen and opens that tab from a direct link.
- `tabs-counts` reports the count on each tab and in the paged list response's `shorts` field.
- `tabs-cross-match` shows the other tab when a search or channel filter matches only there.
- `tabs-queue-url` keeps a shared `/shorts/` link in `/shorts/` form in the queue instead of rewriting it to a watch link.

## How to get to it (user POV)

- Open `/` and choose `Videos` or `Shorts & TikToks` above the category bar.
- Open `/?tab=shorts` directly to land on the Shorts and TikToks tab.
- Search for a Short or TikTok from the Videos tab; the page switches to the tab that holds it.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch --seed real` and `cs-verify doctor` are ok.
- The seed has no Shorts or TikToks, so the journey creates one scratch TikTok and one scratch Shorts link through `POST /api/transcribe` and deletes both at the end.

- **Create clips.** Run `cs-verify journey home-tabs`. It writes a scratch TikTok and a scratch YouTube `/shorts/` transcript through the real JSON transcribe handler.
- **Counts.** `GET /api/transcripts?limit=1` returns `shorts` at least two and `total` including both clips.
- **Videos tab.** Opening `/` shows neither scratch title under the Videos tab.
- **Shorts tab.** Clicking `#tabShorts` shows both titles and sets `?tab=shorts` in the URL.
- **Direct link.** Loading `/?tab=shorts` shows both scratch titles again.
- **Proof.** `proof/home-tabs/home-shorts-tab.png` shows the Shorts and TikToks tab.

## Gotchas

- The seed has no Shorts or TikToks, so the journey adds and removes its own scratch rows.
- `total` in the paged `GET /api/transcripts` response counts both tabs, while `shorts` counts only rows with `is_short` true.
- Product gap: `queue.sh` drains YouTube rows by video id through `monitor.sh --force`, which rebuilds a `watch?v=` URL, so a queued `/shorts/` link is saved with `is_short` 0 and lands in the Videos tab even though the queue row stored the `/shorts/` URL.
