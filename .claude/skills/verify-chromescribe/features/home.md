---
name: home
journey: home
paths:
  - dashboard/public/index.html
  - dashboard/src/index.ts
---

# Home list, search and categories

The home page lists every transcript newest first, filters by category chip, by channel link and by the search box, and lets a user delete a transcript from its card.

## Sub-features

- `home-list` renders the library count, category chips and lazily loaded cards.
- `home-card-preview` shows each card's category, read time and relative age, and at desktop width a two-line TL;DR preview fetched through `GET /api/transcript/<id>/content`.
- `home-tabs` splits the library into `Videos` (long videos, articles and X posts) and `Shorts & TikToks`, remembered in the URL as `/?tab=shorts`. A search or channel with matches only in the other tab shows that tab.
- `home-search` filters titles, channels, categories and tags as the user types.
- `home-categories` filters by a category chip and restores All.
- `home-category-expand` expands the category bar at desktop width with `More` and collapses it with `Less`, remembering the choice in `localStorage`.
- `home-channel` filters by a channel through `/?channel=<name>`.
- `home-thumbnails` loads each video card image through `GET /api/thumb/<videoId>`, which caches the image in R2.
- `home-open-original` opens an article card's stored source through `/api/transcripts/<id>/source`; YouTube, TikTok and X cards link directly to their platform URL.
- `home-delete` deletes one transcript from the card actions after a confirm.

## How to get to it (user POV)

- Open `/` (the route also answers on `/index.html`).
- Type in the search box; at phone width tap the search icon first to open it. After the library loads the placeholder reads `Search <total> transcripts`.
- Read a card's TL;DR preview, category and read time without opening it.
- Choose `Videos` or `Shorts & TikToks` above the category bar.
- Choose a chip under the category bar, choose `More` to show every chip and `Less` to collapse the bar, or choose the channel name on any card.
- Open a card's `⋮` actions and choose `Delete` at desktop width. Below 641px the card has no actions, so delete from the video page More panel instead.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` reports ready and `cs-verify doctor` is ok.
- The seed contains at least one category and one channel.

- **Library loads.** Run `cs-verify journey home`. The card grid fills and `#stats` shows the same total as the `total` field of `GET /api/transcripts?limit=1`.
- **Chips match the API.** The journey compares the chip count with `GET /api/categories` plus the five fixed chips (All and four pinned clusters).
- **A new transcript appears.** The journey publishes a scratch article through `POST /api/transcribe` before opening `/` and finds its title in the grid.
- **Tabs.** The journey saves a scratch TikTok and a scratch `/shorts/` link. Neither title may appear under `#tabVideos`; both must appear after clicking `#tabShorts`, and again on a direct load of `/?tab=shorts`. `proof/home/home-shorts-tab.png` shows the tab.
- **Card previews.** The scratch card's `.card-readtime` matches the row's word count; at desktop width its `.card-summary` shows the TL;DR lead line after the content fetch.
- **Search narrows.** At 390 by 844 the journey taps `#mobileSearchBtn` to open the search overlay, fills `#searchInput` with the scratch title, and only one card remains.
- **Category filters.** The journey reads the first card's category and clicks the matching chip in the category bar. `#stats` reads `N of M videos` and every rendered card carries that category.
- **Category expand.** At desktop width the journey clicks `#categoryExpand`, requires `#categoryFilters` to carry `expanded`, and requires `localStorage["cs-categories-expanded"]` to read `1`.
- **Channel filters.** The journey opens `/?channel=<name>` directly and checks the same `N of M` line; a card channel click filters in place and updates the URL through `history.replaceState`, as covered by the dashboard tests.
- **Delete writes.** At 1280 by 800, where the card action is visible, the journey opens the card's `⋮`, accepts the confirm dialog and chooses `Delete`. The card leaves the grid, the page sends `DELETE /api/transcripts/<id>`, and `GET /api/transcripts/<id>` returns 404.
- **Thumbnails and sources.** Video cards request `GET /api/thumb/<videoId>`; article cards put `/api/transcripts/<id>/source` behind `Open original`, proven by `cs-verify journey article-source`, while video cards link directly to their platform.
- **Proof.** `proof/home/home-phone.png` shows the populated grid, and `proof/home/home-after-delete.png` shows the scratch card gone.

## Gotchas

- `total` in `GET /api/transcripts?limit=1` counts both tabs and `shorts` counts the second one. The seed has no Shorts or TikToks, so `#stats` equals `total` unless a journey adds one.
- The page loads every transcript in the background so search sees the whole library. With the real seed that is 4000 rows and the page stays busy for a few seconds after the first cards render.
- Thumbnails 404 locally because the seeded ids are not real YouTube or TikTok videos, so `/api/thumb/<videoId>` finds nothing to cache; a real id fetches and caches in R2 and answers 200. That console error is expected and is not an assertion.
- The card summary preview is hidden below 641px, so the journey checks it at 1280 by 800.
- The category expand control is hidden at phone width, where the bar scrolls sideways instead; the journey checks it at 1280 by 800.
- The card `⋮` actions, including Delete and Open original, are hidden below 641px, and the phone menu has neither. On a phone the delete path is the video page More panel.
- Product gap: a TikTok card's `Open original` href is built as `https://www.tiktok.com/video/<id>` without the author handle.
- Search is client-side. It only matches rows already loaded, so assert after `#stats` carries a number.
- Deleting a seeded row changes later counts. The journey creates and deletes its own scratch transcript, so reruns keep the seed intact.
