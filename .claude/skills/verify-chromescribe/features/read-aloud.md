---
name: read-aloud
journey: read-aloud
paths:
  - dashboard/src/index.ts
  - dashboard/public/transcript.html
  - dashboard/public/index.html
---

# Read aloud

The video page turns a transcript's stored summary into spoken audio through `GET /api/speak/<id>`. The Worker extracts the summary text, asks Deepgram Aura for MP3 chunks, concatenates them into one cached object in R2 and serves it with byte-range support so the page's audio player can seek and replay without paying for the same speech again.

## Sub-features

- `speak-route` reads the stored markdown for `GET /api/speak/<id>`, keeps the text before `## Full Transcript` or `## Full Article`, strips metadata, heading markers, links and timestamp markers, and splits it into chunks under 600 characters; a missing transcript or body answers 404 and a transcript whose remaining text is empty answers 422.
- `speak-deepgram` calls `https://api.deepgram.com/v1/speak?model=aura-2-thalia-en&encoding=mp3` with `Authorization: Token <DEEPGRAM_API_KEY>`, one POST per chunk with at most six in flight, concatenates the returned MP3 bytes in text order and answers 502 when the service fails.
- `speak-cache` stores the concatenated audio in R2 at `tts/<id>-<hash>.mp3`, keyed by the first 16 hex characters of SHA-256 over the spoken summary text; a replay serves the same bytes without another Deepgram call, and a changed summary writes a new key.
- `speak-ranges` answers with `Content-Type: audio/mpeg`, `Content-Length`, `Accept-Ranges: bytes` and `Cache-Control: public, max-age=31536000, immutable`; `Range` requests answer 206 with `Content-Range` and an unsatisfiable range answers 416 with `Content-Range: bytes */<length>`.
- `speak-ui` offers `Read aloud` in the video More panel and on the `r` key, creates an audio player with controls bound to `/api/speak/<id>`, and includes the action in the shortcut list and command menu.
- `speak-no-warm` leaves speech generation out of background scripts, so audio is requested only when the user chooses Read aloud.

## How to get to it (user POV)

- Open `/transcript.html?id=<id>` for a summarized transcript, open the More panel with `⋮` on desktop or `⋯` on a phone and choose `Read aloud`.
- Press `r` on the video page to start or stop the same audio.
- Use the audio player's controls to play, pause and seek; a replay uses the cached audio.
- Call `GET /api/speak/<id>` directly to fetch the spoken summary.
- A transcript with only a `## Full Article` or `## Full Transcript` body and no text before it answers 422 instead of generating audio.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch --seed real` and `cs-verify doctor` are ok.
- `scripts/fake-ai-entry.mjs` answers the outside Deepgram speech endpoint with deterministic MP3 bytes and logs each call at `GET /__verify/deepgram-calls`; launch supplies a throwaway `DEEPGRAM_API_KEY` so the real Worker sends an authorization header.

- **Create scratch rows.** Run `cs-verify journey read-aloud`. It writes a summarized article and a body-only article through `POST /api/transcribe` and deletes both in its `finally` block.
- **Route validation.** `GET /api/speak/999999999` returns 404 and `GET /api/speak/<body-only id>` returns 422 with `No summary text to read aloud`.
- **Generate and log.** `GET /api/speak/<summarized id>` returns 200, `audio/mpeg`, `Accept-Ranges: bytes`, an immutable year-long cache header, `Content-Length` equal to the body and non-empty bytes. The Deepgram log records one POST with model `aura-2-thalia-en`, encoding `mp3`, a non-zero text length and an authorization header.
- **Cache replay.** A second full GET returns the same bytes and leaves the Deepgram log at one call.
- **Byte ranges.** `Range: bytes=0-15` returns 206 with `Content-Range: bytes 0-15/<length>`, `Content-Length: 16` and the matching prefix; `Range: bytes=<length>-` returns 416 with `Content-Range: bytes */<length>`; neither adds a Deepgram call.
- **Invalidation.** A `PUT /api/transcripts/<id>` changes the summary text; the next GET returns 200 and the Deepgram log grows to two calls.
- **Player.** Opening `/transcript.html?id=<id>` at 390 by 844 makes no `/api/speak/` request. Opening `#menuToggle` and choosing `#readAloudBtn` requests `/api/speak/<id>` (200 or 206), appends `#readAloudPlayer audio` with controls and a `src` path of `/api/speak/<id>`, and records the API response.
- **No background speech.** `node --test dashboard/test/monitor-no-paid-speech.test.mjs` passes, proving monitor, queue, process and backfill scripts never request `/api/speak/`.
- **Proof.** `proof/read-aloud/read-aloud-player.png` and `proof/read-aloud/read-aloud.json`.

## Gotchas

- Deepgram is faked only in the local wrapper: each chunk returns the same tiny valid MP3 and the log records metadata without the token. Real voices, pronunciation and billing are seen only on the live site.
- The spoken text is the summary only; the full transcript or article body is cut off at the `## Full Transcript` or `## Full Article` heading and metadata, heading markers, links and timestamp markers are stripped. An H1 title remains as spoken text, so a raw transcript that still carries its title returns 200 and speaks the title rather than 422.
- The cache key hashes the spoken summary text. Changing only the source or date does not change the key, while changing the H1 title or summary words does, because the title stays in the spoken text; old `tts/<id>-<hash>.mp3` objects stay in R2 when a new key is written.
- Unsatisfiable ranges answer 416, not 200; a request without a `Range` header returns the whole MP3.
- At phone width the `Read aloud` control lives behind `#menuToggle`; the audio element is created lazily on first use and its button toggles Stop while playing.
- A transcript whose stored body has no text before the Full section returns 422; run Summarize first to create the spoken summary. A raw transcript with an H1 title still speaks that title.
