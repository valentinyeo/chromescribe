---
name: x-twitter
journey: x-twitter
paths:
  - process.sh
  - fxtwitter_article.py
  - upload_article.py
  - dashboard/src/index.ts
  - dashboard/public/transcript.html
---

# X (Twitter) posts and videos

ChromeScribe accepts X video posts and X text posts or articles. `process.sh` asks FXTwitter whether a status carries a video, sends video posts through the audio pipeline with an `x:<status id>` transcript id, and extracts text posts and articles through FXTwitter into an article transcript. The transcript page plays an X video inline with X's post embed.

## Sub-features

- `x-video-transcribe` routes an X video status through `process.sh`, keeps `x:<status id>` in D1, and labels the markdown path channel `X`.
- `x-article-transcribe` extracts an X post or article through `fxtwitter_article.py` and stores it as an `article:<hash>` transcript with the host `x.com`.
- `x-inline-player` renders an `x:<status id>` transcript on `/transcript.html?id=<id>` with X's post embed in the video wrapper and the platform placeholder labelled `X`.
- `x-status-id` reads the numeric status id from x.com and twitter.com URLs, including `/i/article/<id>`.
- `x-article-reader` opens the converted X post or article in the article reader with `Read original →` pointing at the post URL.

## How to get to it (user POV)

- Run `bash process.sh https://x.com/<user>/status/<id>` for a video post or an X article.
- Send an X URL through the extension or `queue.sh`.
- Open `/transcript.html?id=<id>` for the resulting transcript; an X video gets the inline post embed and an X text post opens in the article reader.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch --seed real` and `cs-verify doctor` are ok.
- The journey creates two scratch X transcripts through `POST /api/transcribe`, one video post with `**Type:** Video Transcription` and one text post with `**Type:** Article`, and deletes both at the end.

- **Status id parsing.** Run `cs-verify journey x-twitter`. `python3 fxtwitter_article.py --status-id https://x.com/journey/status/<id>` must print the numeric id.
- **X video transcript.** `POST /api/transcribe` with the X status URL and video markdown returns 201. `GET /api/transcripts/<id>` must show `video_id` `x:<id>` and channel `X`.
- **Inline player.** Open `/transcript.html?id=<id>`, require the title, `#placeholderPlatform` reads `X`, click `#videoWrapper`, and require `#videoWrapper.playing` and the iframe `src` on `platform.twitter.com/embed/Tweet.html` with `id=<id>`.
- **X text post.** `POST /api/transcribe` with the second X status URL and article markdown returns 201 with a `video_id` beginning `article:` and channel `x.com`.
- **Article reader.** Open the text-post transcript and require the reader layout, `.open-original` pointing at the X status URL and reading `Read original →`.
- **Real API.** Both pages load through the local Worker with `GET /api/transcripts/<id>` and `GET /api/transcript/<id>/content`.
- **Cleanup.** The journey deletes both scratch transcripts in its `finally` block.
- **Proof.** `proof/x-twitter/x-video.png`.

## Gotchas

- `process.sh` asks FXTwitter with Python `urllib` before choosing the video path, so the live X video download is not driven by the local pipeline journey; the journey proves the Worker routing and inline player, and `fxtwitter_article.py --status-id` proves the status parser.
- Product gap: the multipart audio branch of `POST /api/transcribe` derives the channel as `YouTube` for every parsed upload except TikTok, so an X video sent through `process.sh` is stored with channel `YouTube` unless noembed returns an author; only the JSON markdown path labels the channel `X`.
- Product gap: `/api/thumb/<videoId>` only has a TikTok lookup and treats every other id as a YouTube id, so an X video card requests `img.youtube.com/vi/x:<status>/mqdefault.jpg` and never gets a thumbnail.
- X text posts arrive with `**Type:** Article` and are converted from an X status to an `article:<hash>` row by `POST /api/transcribe`; only markdown carrying `**Type:** Video` keeps the `x:<status id>` id.
- The transcript page plays X videos through `platform.twitter.com/embed/Tweet.html`; the embed has no seek message API, so transcript timestamps are not turned into seek links for X.
- TikTok blocks datacenter downloads and X's metadata is outside the local Worker; the journey posts markdown through the real API instead of downloading from X.
- Delete the scratch transcripts so reruns keep the seed intact.
