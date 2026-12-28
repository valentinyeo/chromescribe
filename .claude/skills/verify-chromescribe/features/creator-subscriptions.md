---
name: creator-subscriptions
journey: creator-subscriptions
paths:
  - dashboard/public/index.html
  - dashboard/public/transcript.html
  - dashboard/src/index.ts
  - dashboard/src/creators.mjs
  - dashboard/src/channels-lib.mjs
---

# Creator subscriptions from every video

Every YouTube and TikTok card on the home list offers `Subscribe` or `Unsubscribe` for the video's creator in its `⋮` menu, and the video page shows the same choice as a button. The page resolves the creator from `GET /api/creators?ids=<ids>`, subscribing posts to `/api/transcripts/<id>/subscribe`, and unsubscribing deletes the channel while keeping its transcripts.

## Sub-features

- `creator-card-button` shows `Subscribe` or `Unsubscribe` in the `⋮` menu of every YouTube and TikTok card on `/`, including TikToks under `/?tab=shorts`, and keeps all cards for the same creator in sync.
- `creator-video-button` shows `Subscribe to <name>` or `Unsubscribe from <name>` under the video title and updates after each action.
- `creator-lookup` returns each video's creator from `GET /api/creators?ids=<ids>` with `channel_id`, `subscribed` and a stable `key`, skipping articles and X posts.
- `creator-subscribe` posts to `/api/transcripts/<id>/subscribe`, resumes a paused channel, and adds a new channel through `POST /api/channels` when needed.
- `creator-unsubscribe` deletes the channel through `DELETE /api/channels/<id>` and keeps the transcripts.
- `creator-refuse` returns 400 for articles and X posts, 404 for unknown transcript ids, and 502 when the creator lookup fails.

## How to get to it (user POV)

- Open `/` at desktop width, open the `⋮` menu on any YouTube or TikTok card and choose `Subscribe` or `Unsubscribe`; TikToks are under the `Shorts & TikToks` tab.
- Open `/transcript.html?id=<id>` and choose `Subscribe to <name>` or `Unsubscribe from <name>` under the title.
- Pause or resume the same channel on `/subscriptions.html` and see the button state follow.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch --seed real` and `cs-verify doctor` are ok.
- The journey creates a scratch TikTok subscription and transcript for it through the API, then deletes both.

- **Subscribed card.** Run `cs-verify journey creator-subscriptions`. The journey subscribes a scratch TikTok handle through `POST /api/channels`, writes a scratch TikTok transcript for that handle, and opens `/?tab=shorts` at 1280x800, because phone cards have no `⋮` menu.
- **Card unsubscribe.** The `.creator-btn` in the scratch card's `⋮` menu reads `Unsubscribe`; clicking it removes the channel from `GET /api/channels`, closes the menu and stays on `/`.
- **Card subscribe.** The same menu then reads `Subscribe`; clicking it creates the channel again with `paused: 0` and restores `Unsubscribe`.
- **Video page.** Opening `/transcript.html?id=<id>` shows `Unsubscribe from <name>`; clicking removes the channel, clicking again on `Subscribe to <name>` adds it back.
- **Cleanup.** The journey deletes the scratch transcript and channel in its `finally` block.
- **Proof.** `proof/creator-subscriptions/creator-card-menu.png`, `creator-card-subscribe.png` and `creator-video-subscribe.png`.

## Gotchas

- Below 641px cards have no `⋮` menu, so subscribe or unsubscribe on the video page.
- A YouTube subscription resolves the creator name through YouTube oEmbed and the channel page, which is offline locally; the journey uses TikTok, where the handle is in the stored source link. `dashboard/test/creators.test.mjs` covers YouTube.
- Articles and X posts have no subscribe button because the monitor cannot follow them.
- Unsubscribing deletes the channel row only; the transcript remains in the library.
- A paused channel counts as not subscribed, so its button reads `Subscribe` and subscribing resumes it.
- The journey creates real channel and transcript rows and removes both at the end.
