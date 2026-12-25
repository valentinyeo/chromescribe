---
name: video
journey: video
paths:
  - dashboard/public/transcript.html
  - dashboard/src/index.ts
  - dashboard/src/timestamps.mjs
---

# Video page

The video page shows one transcript: media player or article reader, summary with a TL;DR, the full transcript, neighbour navigation, and actions such as Copy, Chat on Claude, Download MD, Summarize and Delete.

## Sub-features

- `video-summary` renders the TL;DR and Summary sections on the Summary tab.
- `video-transcript` switches between Summary and Transcript on a phone.
- `video-nav` moves to the previous or newer transcript and shows the position.
- `video-actions` offers Copy and Chat on Claude in the header plus Open original, Download MD, Read aloud, Summarize, Retranscribe and Delete in the More panel.
- `video-read-aloud` exposes the Read aloud control and `r` key for the spoken summary from `GET /api/speak/<id>`, cached in R2 and served with byte ranges. See [Read aloud](./read-aloud.md).
- `video-timestamps` turns `[mm:ss]` markers in the transcript into seek links, and the Worker adds estimated markers to the model input when a video has a duration.
- `video-commands` opens the `Ctrl+K` command menu and the `?` keyboard shortcuts dialog, and routes the single-key actions.
- `video-ai` refreshes a transcript through `POST /api/transcripts/<id>/analyze`; the Worker also exposes `POST /api/transcripts/<id>/summarize` and `POST /api/transcripts/<id>/classify` for the backfill scripts.
- `video-missing` explains a missing or unknown `id`.

## How to get to it (user POV)

- Choose any card on `/`, which opens `/transcript.html?id=<id>`.
- Open `https://chromescribe.yeoux.net/transcript.html?id=<id>` directly.
- Use the `Prev` and `Next` controls, or the `Summary` and `Transcript` tabs on a phone.
- Open `Expand` under the full transcript and choose a timestamp to start the video at that point.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The newest transcript body exists in local R2.

- **Open the newest transcript.** Run `cs-verify journey video`. The journey reads the newest row from `GET /api/transcripts?limit=1`, then opens `/transcript.html?id=<id>` at 390 by 844.
- **Summary matches the body.** The journey reads `GET /api/transcript/<id>/content`, takes the `## TL;DR` block and requires its first 40 characters inside `#mobileSummary`.
- **Transcript tab.** The journey clicks the `Transcript` tab, asserts `#transcriptSide[data-tab="transcript"]`, and requires `#content` to hold the full text.
- **Timestamp seek.** The journey opens the transcript details, finds `#content a.ts` with a numeric `data-t`, clicks the first one and requires `#videoWrapper` to enter its `playing` state at that offset.
- **Navigation.** `#navCounter` matches `N / M`; the newest row has the older `Next` button enabled and the newer `Prev` button disabled, matching `GET /api/transcripts?around=<id>`.
- **More panel.** On a phone the journey clicks `#menuToggle`, asserts `#pageHeader` has `menu-open`, and checks the `#morePanel` Queue link, Read aloud, Download MD and Summarize.
- **Command menu.** `Ctrl+K` opens `#cmdk`, typing `download` narrows `#cmdkList` to the Download MD command, and `?` opens the `#shortcuts` dialog.
- **Desktop layout.** At 1280 by 800 the Summary and Transcript tabs stay, the summary column renders beside the video, and choosing Transcript shows `#content`.
- **Unknown id.** `/transcript.html` without an `id` shows `No transcript ID provided`.
- **Proof.** `proof/video/video-phone-summary.png`, `video-phone-transcript.png` and `video-desktop.png`.

## Gotchas

- The route is `/transcript.html?id=<id>`, not `/transcript?id=<id>`; the short form returns 404.
- Timestamp links are created only for a YouTube or TikTok embed. The player itself is external, so the journey proves the page state and offset, not playback on YouTube.
- Article transcripts (`video_id` begins `article:`) move the summary into the reader column and hide the transcript side, so the journey picks a video row.
- `Read aloud` is answered locally by the fake Deepgram endpoint in `scripts/fake-ai-entry.mjs`; this journey asserts the control is present, and [Read aloud](./read-aloud.md) drives the route, cache, byte ranges and player end to end. `Summarize` runs against the fake `env.AI`, and `process` and `summary-repair` prove that analyze path end to end, so this journey only checks the control.
- `DELETE /api/transcripts/<id>` and Retranscribe change data. The journey leaves them alone; delete is proven on the home page with a scratch row.
- Product gap: the Delete confirmation reads `.title` (the hidden video placeholder title) instead of the `#title` heading, so when the placeholder is empty it names `this transcript`; Retranscribe hardcodes the Windows project directory and `localhost:7681`, so it cannot run from another machine, and even there `process.sh` exits at its existing-transcript check, so Retranscribe cannot replace the transcript.
