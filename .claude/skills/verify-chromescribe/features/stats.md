---
name: stats
journey: stats
paths:
  - dashboard/public/stats.html
  - dashboard/src/index.ts
---

# Stats page

The stats page reports R2 storage by prefix, any stored media files, the D1 transcript count and transcripts per category.

## Sub-features

- `stats-storage` shows the R2 total and a per-prefix table.
- `stats-media` states whether any video or audio objects exist.
- `stats-transcripts` shows the D1 transcript count.
- `stats-categories` lists transcripts per category.

## How to get to it (user POV)

- Open `/stats.html` from a page header or the More panel on a video.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The real seed has 4000 transcripts across 82 categories.

- **Open stats.** Run `cs-verify journey stats`. The journey opens `/stats.html` and waits for `#transcript-count`.
- **Counts match.** `#transcript-count` equals the `total` field of `GET /api/transcripts?limit=1`; the `#category-groups` row count equals `GET /api/categories`.
- **Prefixes.** `#r2-groups` includes the `content/` prefix created by the seed markdown.
- **Media.** `#media-banner` contains `No video or audio files stored (0 media objects)`.
- **Proof.** `proof/stats/stats-desktop.png`.

## Gotchas

- `GET /api/stats` lists the whole R2 bucket, so it is slower than the other endpoints on the real seed. Wait for the number, do not screenshot early.
- The page is desktop-shaped but has a compact phone layout; the journey screenshots at 390 by 844, where the R2 table fits inside the viewport.
- A large media count is a failure of the no-media rule, not a display bug.
- Product gap: cached read-aloud audio is stored under `tts/` as `.mp3`, which `GET /api/stats` counts as a media file; after any Read aloud the no-media banner reports media files and the page footnote that audio is never persisted is false.
