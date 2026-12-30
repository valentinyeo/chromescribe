---
name: article-reader
journey: article-reader
paths:
  - dashboard/public/transcript.html
  - dashboard/src/index.ts
---

# Article reader

An article transcript opens on the video page in a reader layout: the player is hidden, the stored summary and metadata fill the reader column, the transcript side is hidden, and a link to the original article sits under the title. The stored `## Full Article` body is not rendered.

## Sub-features

- `article-layout` switches `/transcript.html?id=<id>` to the reader when `video_id` begins `article:`: the player is hidden, the reader fills the column, and the transcript side is hidden.
- `article-summary` renders the stored TL;DR and Summary in the reader column; the same stored summary is also written to the hidden `#mobileSummary` container.
- `article-title` takes the title from the markdown H1 and shows the article host and read time beneath it.
- `article-original` shows `Read original →` under the title when the markdown carries a `**Source:**` line.
- `article-missing-summary` shows the Summarize banner in the reader when the stored body has no TL;DR; the hidden `#mobileSummary` container reads `No summary yet.`

## How to get to it (user POV)

- Open `/`, choose an article card, and read the summary in the reader.
- Open `/transcript.html?id=<article id>` directly.
- Choose `Read original →` under the title to open the publisher's page.
- At phone width the reader keeps the same layout; the transcript side, including its Summary tab, is hidden.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The journey creates a scratch article through `POST /api/transcribe` with `markdown_content`, a markdown H1 and a `**Source:**` line.

- **Create.** Run `cs-verify journey article-reader`. It writes a scratch article whose body carries `## TL;DR`, `## Summary` and `## Full Article`.
- **Reader layout.** The journey opens `/transcript.html?id=<id>` at 390 by 844 and requires `#videoWrapper` to be hidden, `#articleReader` to be visible, `.transcript-side` to be hidden, and `#content` to sit inside `#articleReader`.
- **Title and metadata.** `#title` reads the markdown H1, and `#meta` names the article host and a read time.
- **Summary.** `#articleReader` carries the TL;DR lead line and the Summary bottom line; the hidden `#mobileSummary` carries the same TL;DR.
- **Original link.** `.open-original` reads `Read original →` and its `href` equals the `**Source:**` URL.
- **Real API.** The page makes `GET /api/transcripts/<id>` and `GET /api/transcript/<id>/content` against the local Worker.
- **Empty summary.** A second scratch article without a TL;DR opens in the reader, the visible `.summarize-banner` reads `Not summarized yet`, and the hidden `#mobileSummary` reads `No summary yet.`.
- **Cleanup.** The journey deletes both scratch transcripts.
- **Proof.** `proof/article-reader/article-reader-phone.png`.

## Gotchas

- The reader is only for rows whose `video_id` begins `article:`; a video row keeps the player and the transcript side.
- The reader keeps the metadata lines above `## TL;DR`, so assert the summary text rather than the first line.
- Known product gap: an article row with no TL;DR shows the shared Summarize banner that says only the raw transcript is shown. Article rows render the metadata and summary only and never the `## Full Article` body, so that banner is misleading and the article body is not readable in the app; `Read original →` is the only path to it.
- `Read original →` opens the publisher directly from the markdown `**Source:**` line, unlike the card `Open original` redirect route in [Article original link](./article-source.md).
- The page reads the same stored body for the summary and the reader, so a missing body fails before the reader can render.
- Delete the scratch transcript at the end so a rerun does not leave rows.
- Product gap: the article branch of `init()` returns before `loadNav(id)`, so an article transcript never loads its neighbours; the Prev and Next controls stay disabled and `#navCounter` stays empty while video transcripts get both.
