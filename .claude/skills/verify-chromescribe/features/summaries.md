---
name: summaries
journey: summaries
paths:
  - dashboard/src/index.ts
  - dashboard/src/timestamps.mjs
  - dashboard/public/transcript.html
  - dashboard/public/index.html
---

# AI summaries and classification

ChromeScribe turns a transcript into a structured summary with `## TL;DR`, `## Summary` and `## Talking Points`, estimates timestamps for video prompts, and stores a short category with topical tags. The same analysis runs when audio is uploaded, from the transcript page Summarize button, through the analyze endpoint and from the backfill scripts.

## Sub-features

- `summary-format` requires exactly `TL;DR`, `Summary` and `Talking Points` in order, retries the model once on a failed or malformed response, preserves the original header and stores the full transcript or article inside a details block.
- `summary-timestamps` adds estimated `[m:ss]` markers to the model input only for non-article transcripts with a positive duration and instructs the model to copy those markers.
- `summary-classify` asks for a JSON category and 3-5 tags, prefers existing categories, rejects empty or forbidden categories, and retries once before failing.
- `summary-analyze` is `POST /api/transcripts/<id>/analyze`: it summarizes, classifies, updates the R2 body, D1 word count, category and tags, and reports `summarized` plus `classified`; an unknown id is 404.
- `summary-routes` are `POST /api/transcripts/<id>/summarize`, which rewrites only the body and word count, and `POST /api/transcripts/<id>/classify`, which updates category and tags and accepts `exclude_category` in its JSON body.
- `summary-ui` shows the TL;DR in the transcript Summary view, shows a Summarize banner on a raw transcript, labels the button `Summarize` or `Re-summarize` and posts the button to the analyze route.

## How to get to it (user POV)

- Upload audio or run `process.sh`, `monitor.sh` or `queue.sh`; the new transcript gets its summary and category automatically.
- Open `/transcript.html?id=<id>` and choose `Summarize` in the More panel for a raw transcript, or `Re-summarize` for an existing summary.
- Read the TL;DR, Summary and Talking Points in the transcript Summary view and the category pill under the title.
- Run the backfill scripts or call the analyze, summarize and classify routes directly.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch --seed real` and `cs-verify doctor` are ok.
- The fake AI logs every call at `GET /__verify/ai-calls`; `[[verify:bad-summary]]` makes it return an incomplete summary so the rejection path can be driven.

- **Raw article opens.** Run `cs-verify journey summaries`. It writes a scratch article through `POST /api/transcribe` whose markdown has no TL;DR, then opens `/transcript.html?id=<id>` at 390 by 844 and requires the visible `.summarize-banner` and `No summary yet.` in `#mobileSummary`.
- **Analyze writes the summary.** `POST /api/transcripts/<id>/analyze` returns 200 with `summarized` and `classified` true, category `Journey Verification` and a non-empty tags list. The stored body has `## TL;DR`, `## Summary` and `## Talking Points` in that order, preserves `**Source:**` and the `## Full Article` details block, and the D1 word count equals the stored body's word count.
- **Model calls.** The fake AI log records exactly two Gemma calls for the successful analyze, one summarization and one classification, and no Whisper call.
- **Classification update.** `POST /api/transcripts/<id>/classify` with `{"exclude_category":"Journey Verification"}` returns category `Local Verification` and D1 reflects it; the reloaded article page shows the fake TL;DR and the category pill.
- **Rejected output.** A second scratch article body carries `[[verify:bad-summary]]`. `POST /api/transcripts/<id>/analyze` returns 502, makes two Gemma summarization attempts, leaves the stored body byte-for-byte unchanged and adds no TL;DR. `POST /api/transcripts/999999/analyze` returns 404.
- **Proof.** `proof/summaries/summaries.json`, `summary-before.png` and `summary-after.png`.

## Gotchas

- JSON `POST /api/transcribe` with `markdown_content` stores the markdown without calling AI; the multipart audio branch summarizes and classifies automatically, while `process.sh`, monitor and queue call `/analyze` explicitly for the other paths.
- The summary format check inspects the model's top-level `##` headings after the first `## TL;DR`; a bare TL;DR or a missing section is rejected after one retry and never overwrites R2.
- Estimated timestamps are added only when `video_id` does not start with `article:` and `duration > 0`; article prompts receive the plain instruction to omit timestamps and talking-point markers.
- The fake AI returns `Journey Verification` normally and `Local Verification` when `Journey Verification` appears as the forbidden category; the bad-summary marker must be inside the transcript or article body to reach the model prompt.
- Classification failure after a successful summary keeps the summary and returns `classified: false` with a warning, so assert both fields separately.
- Delete both scratch transcripts in the journey's `finally` block so reruns preserve the seed counts.
