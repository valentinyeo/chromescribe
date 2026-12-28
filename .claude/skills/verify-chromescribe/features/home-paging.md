---
name: home-paging
journey: home-paging
paths:
  - dashboard/public/index.html
  - dashboard/src/index.ts
---

# Home paged list loading

The transcript list is paged so the first view renders quickly. `GET /api/transcripts` accepts `limit` and `offset`, returns the card columns, a total and a `shorts` count, and answers conditional requests with an ETag. The home page requests the first 60 cards, fills the rest in background pages of 500, and renders more batches as the sentinel nears the viewport; search and filters then read the merged library.

## Sub-features

- `paging-limit-offset` pages `GET /api/transcripts?limit=N&offset=M` newest first with `total` and `shorts` fields and card-only columns including `is_short`, clamping limit to 1 through 500.
- `paging-etag` sends an ETag with `Cache-Control: private, no-cache` and answers a matching `If-None-Match` with 304 and an empty body.
- `paging-first-page` loads `/api/transcripts?limit=60` first and renders those cards before the rest arrive.
- `paging-background-fill` fetches the remaining rows from offset pages of 500 and merges them into the library.
- `paging-sentinel` renders cards in batches of 60 as the sentinel under the grid approaches the viewport.
- `paging-filter-merged` lets search and filters find a row that was outside the first page.

## How to get to it (user POV)

- Open `/`: the first cards appear from the first page while the rest of the library loads in the background.
- Scroll toward the bottom of the list to render the next batch of cards.
- Search for an older transcript; the result appears once the full library has merged.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The journey creates one scratch article for the newest row and deletes it at the end.

- **Paged API.** Run `cs-verify journey home-paging`. `GET /api/transcripts?limit=5` returns at most five rows, the `total` count, the `shorts` count, card fields such as `duration_formatted`, `created_at_formatted` and boolean `is_short`, and no `srt_path`; `offset=5` returns the next non-overlapping page.
- **Clamp.** `limit=100000` returns at most 500 rows and `limit=0` returns one row.
- **Conditional request.** The response carries a quoted 64-hex ETag and `Cache-Control: private, no-cache`; resending `If-None-Match: W/<etag>` returns 304 with an empty body, while a different ETag returns 200.
- **First page and fill.** The home page requests `/api/transcripts?limit=60` first; when the library has more than 60 rows it also requests offset pages with `limit=500&offset=60`.
- **Initial batch and sentinel.** Before scrolling the page renders the first batch of 60 cards; scrolling to the bottom renders more cards, or every row when the seed fits one batch.
- **Merged search.** Filling `#searchInput` with the oldest row's title at 1280 by 800 finds that card even when it sits past the first page.
- **Proof.** `proof/home-paging/paging-home.png` shows the loaded home list.

## Gotchas

- The unpaged `GET /api/transcripts` still returns every row with every column; only a call with `limit` or `offset` uses the paged shape and includes `total` and `shorts`.
- `limit` is clamped to 1 through 500, so the background fill uses repeated 500-row pages rather than one call.
- With the real seed the background fill is about eight parallel page requests, so wait for `#stats` to show the API total before asserting merged search.
- With `--seed small` the whole library fits the first page, so there is no offset request or sentinel growth to observe; the journey checks the paged API and merged search in both seeds.
- More cards render only when the `#gridSentinel` intersects the viewport plus its root margin; wait for the card count to grow after scrolling rather than using a fixed delay.
- The scratch article is deleted in the journey's `finally` block so reruns keep the seed intact.
