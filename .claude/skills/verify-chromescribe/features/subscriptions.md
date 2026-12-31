---
name: subscriptions
journey: subscriptions
paths:
  - dashboard/public/subscriptions.html
  - dashboard/src/index.ts
  - dashboard/src/channels-lib.mjs
  - dashboard/src/creators.mjs
  - dashboard/src/topics.mjs
  - dashboard/public/index.html
  - dashboard/public/transcript.html
---

# Subscriptions page

The subscriptions page lists monitored channels, filters them, subscribes a new channel, and pauses, resumes or removes one.

## Sub-features

- `subscriptions-list` lists channels grouped by topic, largest group first and `Other` last, with transcript counts and a link to each group. A channel's topic comes from the categories of most of its transcripts. The `Topic` / `A–Z` switch groups by first letter instead, and the browser remembers the choice.
- `subscriptions-filter` narrows the list and reports `N of M subscriptions`.
- `subscriptions-add` subscribes a URL, `@handle` or UC id through the form.
- `subscriptions-pause` and `subscriptions-resume` toggle monitoring through `PATCH /api/channels/<id>`.
- `subscriptions-remove` removes the channel through `DELETE /api/channels/<id>` and keeps its transcripts.
- `subscriptions-video` shows `Subscribe` or `Unsubscribe` on every YouTube and TikTok card on `/` (TikToks sit under `/?tab=shorts`) and on the video page. State comes from `GET /api/creators?ids=<ids>`; subscribing posts to `/api/transcripts/<id>/subscribe` and unsubscribing deletes the channel.
- `subscriptions-refresh` lets the CLI repair a YouTube row through `POST /api/channels/<id>/refresh`.

## How to get to it (user POV)

- Open `/subscriptions.html` from a page header or the More panel on a video.
- Paste a channel link in `Add channel` and choose `Subscribe`.
- Choose `Subscribe` or `Unsubscribe` beside the creator on any video card, or under the title on the video page.
- Choose `Pause`, `Resume` or `Remove` on any row.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The seed contains 76 channels.

- **Subscribe.** Run `cs-verify journey subscriptions`. The journey posts a TikTok profile URL to `POST /api/channels`, which needs no network, and requires the row id `tiktok:@<handle>`.
- **List matches the API.** The journey opens `/subscriptions.html` and compares `#count` with `GET /api/channels`, then finds the new `@handle` row.
- **Topics.** The journey requires every `<h2>` on the page to match a `topic` from `GET /api/channels`, more than one group, and one `#topics` link per group. It then presses `A–Z`, requires single-letter groups, and switches back.
- **Filter.** Filling `#filter` with the handle makes `#count` start with `1 of`.
- **Pause and resume.** Clicking the row's `Pause` button makes the row read `Paused` and `GET /api/channels` report `paused: 1`. Clicking `Resume` reverses both.
- **Remove.** Accepting the confirm dialog and clicking `Remove` takes the row out of the list, and the channel disappears from `GET /api/channels`.
- **From a video.** The journey publishes a scratch TikTok transcript from the subscribed handle and opens `/?tab=shorts`. Its card reads `Unsubscribe`; choosing it deletes the channel and stays on `/`. The video page then reads `Subscribe to`, and choosing it brings the channel back.
- **Refresh.** `chromescribe channels --refresh` posts to `/api/channels/<id>/refresh`; `cli/test/cli.test.mjs` proves the CLI side, and the Worker test covers the resolution.
- **Proof.** `proof/subscriptions/subscriptions-phone.png` and `subscriptions-after-remove.png`.

## Gotchas

- A YouTube URL or handle makes the API call YouTube to resolve the channel name, which fails offline. The journey subscribes a TikTok profile instead.
- Subscribing from a YouTube video asks YouTube for its creator, so `dashboard/test/creators.test.mjs` covers that path. The journey uses TikTok, where the handle is in the stored source link.
- Articles and X posts have no subscribe button, because the monitor cannot follow them.
- Remove needs a dialog handler.
- Paused channels still count as subscriptions and still appear in the list.
- The seeded channel list includes nine TikTok rows; both platforms share the page.
