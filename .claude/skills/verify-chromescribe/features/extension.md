---
name: extension
journey: extension
paths:
  - extension/**
---

# Chrome extension

The Manifest V3 extension puts the current page in the share queue, adds transcribe and watch-channel buttons on YouTube, and queues TikTok favourites.

## Sub-features

- `extension-toolbar` handles a toolbar click in `background.js`: an already transcribed page opens its transcript, and any other page is queued and the queue page opens. A refused link or a network error puts `!` on the icon with the reason in its tooltip.
- `extension-context-menu` adds `Process with ChromeScribe` to the page and link context menus, with the same outcomes as the toolbar for the clicked page or link.
- `extension-queue` sends the page through `POST /api/queue` on https://chromescribe.yeoux.net with the dashboard login. Signed out, it opens the queue page so the user can sign in, and queues nothing.
- `extension-youtube-buttons` adds Transcribe to watch pages and video cards, and Watch channel to watch pages, channel pages and video cards; Transcribe queues the video without leaving the page, and Watch channel subscribes through `POST /api/channels` and shows Subscribed or Already subscribed.
- `extension-tiktok-saves` checks TikTok favourites every 15 minutes, queues new videos through `POST /api/queue` with the dashboard login, and stops on a signed-out response so unqueued videos retry after sign-in.
- `extension-library-status` marks videos that already have a transcript.

## How to get to it (user POV)

- Load `extension/` as an unpacked extension in Chrome or Edge.
- Click the toolbar icon on a page: an already transcribed page opens its transcript, and any other page is queued and the queue page opens.
- Right-click a page or a link and choose `Process with ChromeScribe` to queue it.
- On YouTube, use the injected Transcribe, Watch channel and card action buttons.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` is ok.
- The journey reads `extension/manifest.json`, `extension/background.js` and `extension/tiktok-saves.js`, then evaluates `background.js` in a Node VM with a stubbed `chrome` API. Queue posts go to the running Worker; the transcript list is stubbed.

- **Manifest.** Run `cs-verify journey extension`. The journey requires Manifest V3, a `background.js` service worker, a content script on `*://*.youtube.com/*`, and no `default_popup` or `side_panel` entry.
- **Toolbar action.** The journey calls the captured `chrome.action.onClicked` listener for a fresh YouTube page. The Worker must hold a pending queue row for that page, and the service worker must open `/queue.html`.
- **Existing transcript.** A second listener run returns one transcript with that video id from the stubbed dashboard list. The service worker must open `/transcript.html?id=42` and queue nothing.
- **Context menu.** The journey calls the captured `chrome.contextMenus.onClicked` listener with a YouTube link. The Worker must hold a pending queue row for that link.
- **Signed out and refused links.** `dashboard/test/extension-queue.test.mjs` covers the sign-in, refused-link and network-error outcomes.
- **TikTok saves.** `tiktok-saves.js` must post to `/api/queue` on a 15-minute alarm.
- **Proof.** `proof/extension/extension-action.json` records every URL the service worker opened and every page it queued.

## Gotchas

- The journey does not cover the Cloudflare Access login: the local Worker runs without it, so a real click needs the browser signed in at https://chromescribe.yeoux.net.
- The journey evaluates `background.js` and checks `tiktok-saves.js`, but never loads `content.js`; the injected Transcribe, Watch channel and card buttons are covered from source only.
- Product gap: `background.js` merges 24 hardcoded `DEFAULT_WATCHED_CHANNELS` and every row from `GET /api/channels` into the known channel list, so the injected Watch channel button treats those channels as subscribed and skips `POST /api/channels` even when the server has no subscription, and treats a paused channel as subscribed instead of resuming it.
- `popup.html`, `popup.js`, `sidepanel.html` and `sidepanel.js` are not referenced by `manifest.json`: the toolbar icon runs the service worker directly. They are dead files, not a user path.
- Loading the extension for real in Chromium needs a persistent context with `--load-extension`. The journey deliberately avoids that flakiness.
