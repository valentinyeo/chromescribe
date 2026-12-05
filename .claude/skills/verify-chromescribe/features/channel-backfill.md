---
name: channel-backfill
journey: channel-backfill
paths:
  - backfill_jimmyreilly.sh
  - monitor.sh
  - lib/analyze.sh
  - lib/cf_access.sh
---

# Backfill a whole channel

`backfill_jimmyreilly.sh` fills a channel's backlog in one run: it enumerates the channel's uploads with `yt-dlp`, skips every video the dashboard already holds, and sends the rest through `monitor.sh --force`, so each new video gets the same transcription and analysis as a monitored upload. The script is pinned to `https://www.youtube.com/@thejimmyreilly/videos` and keeps its progress in `.jr_videos.tsv`, `.processed_videos` and `backfill_jimmyreilly.log` beside itself.

## Sub-features

- `channel-enumerate` runs `yt-dlp --flat-playlist --print "%(id)s\t%(title)s"` once and caches the id and title of every upload in `.jr_videos.tsv`.
- `channel-existing` compares each id with `GET /api/transcripts` and skips a video that already has a transcript, counting it as `SKIP` and recording it in `.processed_videos`.
- `channel-process` runs `monitor.sh --force <id> <title>` for every missing video and counts `OK` or `FAIL`.
- `channel-resume` reuses the cached upload list and the existing log, so a rerun does not enumerate the channel again.
- `channel-report` prints one `=== backfill start` line, a per-video `[i/total]` line and a final `=== backfill end: N ok, N skip, N fail of N ===` line.

## How to get to it (user POV)

- Run `bash backfill_jimmyreilly.sh` from the repo root on a machine with `yt-dlp`, `ffmpeg`, Python 3 and the Access values in the environment.
- Read `backfill_jimmyreilly.log` to see each video's transcription and analysis lines.
- Run it again after an interrupted run: the cached list keeps the same uploads, and every video already in the dashboard is skipped.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch --seed real` and `cs-verify doctor` are ok.
- The journey copies `backfill_jimmyreilly.sh`, `monitor.sh` and `lib/cf_access.sh` and `lib/analyze.sh` into a temp directory, replaces the script's hardcoded workers.dev host with the local base, and puts a stub `yt-dlp` on `PATH` that answers the playlist call with two ids and writes 10 seconds of real `ffmpeg` audio for a download.

- **Existing video.** The journey takes the oldest seeded transcript, so `GET /api/transcripts` already carries its id as the last line of the list.
- **Run the backfill.** The journey runs the copied `backfill_jimmyreilly.sh`. It must exit 0 and print `Enumerated 2 videos`, `SKIP (already in dashboard): <existing id>` and `PROCESS: <fresh id>`.
- **Summary line.** The last stdout line must read `=== backfill end: 1 ok, 1 skip, 0 fail of 2 ===`.
- **Real pipeline for the fresh video.** The log must carry `Force mode: processing video <fresh id>`, `Transcribed and uploaded as #<id>` and `Analysis complete`, and the Worker log must show `POST /api/transcribe 201` and `POST /api/transcripts/<new id>/analyze`.
- **Written row.** A read-only D1 query must find the new `video_id`, and `GET /api/transcript/<id>/content` must return a body with `## TL;DR`.
- **State.** `.processed_videos` must hold both ids.
- **No notification.** The log must not print `Telegram sent`, because `CHROMESCRIBE_TELEGRAM` is off.
- **Proof.** `proof/channel-backfill/channel-backfill.json` records the two ids, the stdout, the log and the new row.
- **Cleanup.** The journey deletes the fresh transcript it created and leaves the seeded one alone.

## Gotchas

- The script hardcodes the workers.dev host and ignores `CHROMESCRIBE_API`; the journey patches a copy. That is a product gap shared with the other backfill scripts.
- The script is pinned to `@thejimmyreilly`. It is not a general channel argument, so the journey proves the loop, the skip rule and the reporting, not another channel.
- `.jr_videos.tsv` caches the upload list, and `.processed_videos` is the same file `monitor.sh` uses. A stale list means a new upload is missed until the file is removed, so the journey deletes its stub directory before every run.
- `yt-dlp` needs live YouTube; TikTok blocks datacenter IPs, so the stub stands in for the download. `ffmpeg` and the dashboard are real.
- The Telegram token is overridden to `disabled` in the script itself and notifications are off by default, so the journey asserts no send instead of faking a send.
- The log grows across runs and is not rotated. Delete it to start a clean report.
- Product gap: the skip test is `echo "$EXISTING" | grep -qFx "$VID"` under `set -uo pipefail`. When `grep -q` exits before `echo` finishes writing the full list, `echo` dies with SIGPIPE and the pipeline reports 141, so a video whose id sits near the top of `GET /api/transcripts` is processed again. The Worker's duplicate check stops a second row and answers 200, but the summary is regenerated and the run counts `OK` instead of `SKIP`. The journey's skip step uses the oldest seeded row, whose id is the last line, so the whole list is read before the match.
