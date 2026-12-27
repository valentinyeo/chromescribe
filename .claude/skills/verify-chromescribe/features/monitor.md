---
name: monitor
journey: monitor
paths:
  - monitor.sh
  - lib/youtube_feed.py
  - lib/cf_access.sh
  - lib/analyze.sh
---

# monitor.sh

`monitor.sh` polls active channels for new uploads, transcribes each new video, analyses it, and optionally sends a Telegram message.

## Sub-features

- `monitor-channels` reads active channels from `GET /api/channels?active=1`, falling back to `channels.txt`.
- `monitor-force` processes one given video with `--force <video_id> [title]`, or a TikTok video URL with `--force https://www.tiktok.com/@<handle>/video/<id>`.
- `monitor-youtube` reads each channel's feed and skips Shorts and processed ids.
- `monitor-queue` posts each new YouTube video to `/api/queue` instead of downloading it when `MONITOR_QUEUE_YOUTUBE=1`, so the Windows box downloads it. The id is marked processed once the API reports a transcript. Covered by `dashboard/test/monitor-shorts.test.mjs`, not by this journey.
- `monitor-tiktok` seeds a TikTok backlog on first run when the listing has at least ten videos, and processes at most five new videos per run.
- `monitor-transcribe` uploads audio or combined chunks and analyzes the result.
- `monitor-analysis-retry` retries the analyze call up to three times and stops once the server has written the TL;DR. See [Summary repair](./summary-repair.md).
- `monitor-telegram` notifies Telegram only when `CHROMESCRIBE_TELEGRAM=1`.
- `monitor-state` records processed ids in `.processed_videos`.

## How to get to it (user POV)

- A cron job runs `bash monitor.sh` every few hours.
- Run `bash monitor.sh --force <video_id> "<title>"` to transcribe one video by hand.
- Run `bash monitor.sh --force https://www.tiktok.com/@<handle>/video/<id>` to transcribe one TikTok video by hand.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok. The force run stubs our API; the polling run drives the real local Worker.
- The force run copies `monitor.sh`, `lib/cf_access.sh` and `lib/analyze.sh` into a temp directory, with stub `curl`, `yt-dlp` and `ffmpeg` on `PATH`.
- The polling run copies the same files into a second temp directory, stubs `lib/youtube_feed.py` and the YouTube Shorts check, and leaves the Worker, D1 and R2 real. It pauses the seeded TikTok channels for the run because TikTok blocks datacenter IPs, then restores them.

- **Force one video.** Run `cs-verify journey monitor`. The journey runs `monitor.sh --force MONITOR0001 "Journey monitor video"` with `CHROMESCRIBE_TELEGRAM=0`.
- **Upload and analysis.** stdout must show `Transcribed and uploaded as #42` and `Analysis complete (word_count=900, category=Health)`.
- **State.** `.processed_videos` must contain `MONITOR0001`.
- **No notification.** The recorded curl calls must not include `api.telegram.org`.
- **Notification enabled.** A second force run with `CHROMESCRIBE_TELEGRAM=1` must print `Telegram sent` and record one `api.telegram.org` call.
- **Channel polling.** The journey runs `monitor.sh` with no `--force` against the local Worker. stdout must show `Checking channels for new videos`, `Checking channel: <id>`, `Transcribed and uploaded as #<id>`, `Analysis complete`, and `Done. Processed 1 new video(s) today.` The Worker log must show `GET /api/channels 200`, and the new row's stored body must carry `## TL;DR`.
- **Polling state.** `.processed_videos` must contain the polled video id, and the polling run must send no Telegram message.

## Gotchas

- The polling run stubs `lib/youtube_feed.py` and the YouTube Shorts check, because both are outside systems. The Worker, D1 and R2 are real. The stub returns one new video for one active YouTube channel and nothing for the rest.
- The polling run pauses the seeded TikTok channels and restores them in its `finally` block, so no journey makes a datacenter TikTok request.
- `--force` does not skip already processed ids; it is the manual path.
- Telegram stays off unless the environment sets `CHROMESCRIBE_TELEGRAM=1`. Both the default and enabled branches are driven with the curl stub.
- Real transcription needs Workers AI and live downloads. The stubs answer both, and the real HTTP handling is covered by the dashboard tests.
- The journey does not drive `--force` with a TikTok URL because TikTok blocks datacenter IPs; the source parses the handle and video id and calls the TikTok transcription path.
- Product gap: the multipart upload already summarizes and classifies through `/api/transcribe`, then `monitor.sh` calls `/api/transcripts/<id>/analyze` again for the same transcript, duplicating the model calls.
