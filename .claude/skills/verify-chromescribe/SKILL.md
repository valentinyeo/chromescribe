---
name: verify-chromescribe
description: Verify ChromeScribe changes with cs-verify. Launches the real Worker and pages locally against seeded D1 and R2 with only the Workers AI binding faked, checks readiness, drives every user feature in headless Chromium or through the real CLI and shell pipelines, saves proof, and reports one JSON object per command. Use after any change to dashboard/, cli/, tools/, process.sh, queue.sh, monitor.sh or extension/, and for screenshot or journey proof before a PR.
---

# Verify ChromeScribe

ChromeScribe has four surfaces: the web app (Cloudflare Worker plus static pages in `dashboard/`, primary), a Bash CLI (`cli/chromescribe`), shell pipelines (`process.sh`, `queue.sh`, `monitor.sh`) and a Chrome extension. One tool drives all of them.

```bash
S=.claude/skills/verify-chromescribe/scripts
$S/cs-verify launch
$S/cs-verify doctor
$S/cs-verify journey all
$S/cs-verify select --base origin/master
$S/cs-verify cleanup
```

Every subcommand prints one JSON object on stdout. Exit 0 means the command worked, 1 means a check failed, 2 means bad usage. `--help` on the tool or any subcommand prints the usage, options, output shape, examples and notes as JSON.

Rules that do not change:

- Never deploy. Deploys run from `master` through `.github/workflows/deploy.yml`.
- Never call the live API with the service key, and never print a key.
- The local config always drops the `[ai]` block and starts the Worker through `scripts/fake-ai-entry.mjs`. Never put the binding back to drive an AI route: Workers AI runs remote and bills.
- In the running Worker only `env.AI` and the outside Deepgram speech endpoint are faked. The handler, D1, R2 and every page are the real ones. The `extension` journey stubs the dashboard list fetch in its Node VM while its queue posts reach the running Worker, and the `monitor` force run stubs `curl` for its API calls; both feature files say so.

## Launch

`$S/cs-verify launch [--port N] [--seed small|real]` from the repo root.

It copies `dashboard/wrangler.toml` without the `[ai]` block into `$CS_VERIFY_DIR` (default `/tmp/cs-verify`), points `main` at `scripts/fake-ai-entry.mjs`, applies `dashboard/schema.sql` and the seed rows to a fresh local D1, writes every `dashboard/public/*.html` page and every transcript body to local R2, then starts `wrangler dev` on `127.0.0.1:8799` with `CHRO10_API_GATE=0` and a throwaway `DEEPGRAM_API_KEY`.

`scripts/fake-ai-entry.mjs` imports the real Worker from `dashboard/src/index.ts` and adds one thing to `env`: an `AI` object whose `run(model, input, options)` answers deterministically and never touches the network. Whisper `@cf/openai/whisper-large-v3-turbo` returns `text` plus `segments`; `@cf/google/gemma-4-26b-a4b-it` returns a three-section `## TL;DR` / `## Summary` / `## Talking Points` markdown for the summary call and a JSON `{category, tags}` for the classification call. It logs every call as model, gateway task, input unit and input size, served at `GET /__verify/ai-calls` and cleared with `DELETE /__verify/ai-calls`. The same wrapper answers the outside Deepgram speech endpoint with deterministic MP3 bytes, logs model, encoding, method, text length and authorization presence at `GET /__verify/deepgram-calls`, and clears with `DELETE /__verify/deepgram-calls`.

Ready means `GET /api/transcripts` returns `"success":true` and one seeded transcript body reads back from R2. A full real seed takes a few seconds, not minutes.

- `--seed real` (default) seeds 4000 transcripts across 82 categories and 76 channels, 157 queue rows in mixed states, and an average of 4600 words per transcript.
- `--seed small` seeds 6 transcripts for a quick smoke. Every journey still runs.
- The tool refuses to start when its own instance is running or the port belongs to another process. Set `CS_VERIFY_PORT` and `CS_VERIFY_DIR` to run a second instance beside the first.
- Needs Node 22, global `wrangler` and global `playwright` with Chromium in `~/.cache/ms-playwright`. A missing tool fails with the install command.

## Doctor

`$S/cs-verify doctor` is read-only and takes a few seconds. It checks the recorded pid is alive, `ffmpeg` is on PATH, the local config has no `[ai]` block, the config's `main` is the fake AI entry, `GET /__verify/ai-calls` and `GET /__verify/deepgram-calls` answer on the running instance, the API answers, the home page is 200, a transcript body reads back from R2, and prints the D1 counts and the commit. Every failed check carries the command that fixes it.

Run it before the first journey and whenever anything looks off.

## Drive

`$S/cs-verify journey <feature|all> [--video]` runs the scripted journeys declared by the feature files. Journeys run one at a time against the one instance.

- Browser journeys open the real pages in headless Chromium at 390 by 844, or 1280 by 800 where the layout differs.
- CLI and shell journeys run the real `cli/chromescribe`, `process.sh`, `queue.sh`, `monitor.sh` or extension service worker with the repo's existing stubs.
- Each journey asserts user-visible end state plus the side effect where the feature writes data: the API response, a read-only D1 row, a file on disk.
- `--video` records a `.webm` of each browser journey.
- A failed journey still lets the rest run, so one command reports every failure.

Pick journeys by hand or let `select` pick:

```bash
$S/cs-verify select --base origin/master
```

It reads the `paths:` globs in each feature file and lists the features whose files changed. An unmatched change under `dashboard/src` or `dashboard/public` selects every feature; docs-only changes select none.

Use the browser for anything a user sees. Use the Node test suites for logic, and the CLI and shell journeys for the pipelines. The suites are the commands CI runs through `tools/run-checks.sh` in the `pstack-verifier` job:

```bash
node --test tools/*.test.js
node --test cli/test/*.test.mjs
cd dashboard && node --test test/*.test.mjs
```

AI routes (`/api/whisper`, `/api/transcribe` audio, `/api/transcripts/:id/analyze`, `/summarize`, `/classify`) run locally against the fake AI, and `/api/speak` runs against the fake Deepgram endpoint, so a journey can prove them through the real handler and the fake call logs. `add-video` and `read-aloud` do exactly that. Remote inference, speech voices, billing and model quality stay out of reach, which is what `dashboard/test/` covers.

## Steps the local setup skips

Production does each of these and the local instance does not. Each line names where the step is covered instead.

- **Workers AI and AI Gateway.** Locally `scripts/fake-ai-entry.mjs` answers `env.AI`. The real handlers run against that fake. Model output, gateway tags and billing are seen only on the live site.
- **Deepgram speech.** Locally `scripts/fake-ai-entry.mjs` answers the outside Deepgram speech endpoint with deterministic MP3 bytes. The real handlers run against that fake; real voices, pronunciation and billing are seen only on the live site.
- **Access login and the API gate.** Launch sets `CHRO10_API_GATE=0`. The gate is covered by `dashboard/test/access-gate.test.mjs`, and every deploy runs `tools/live-check.mjs --require-login`, which fails unless the live API refuses calls without a login.
- **Remote D1, R2 and the custom domain.** Locally they are wrangler's local stores on `127.0.0.1`. `tools/live-check.mjs` checks the live pages, the API and the public reports after every deploy.
- **YouTube and TikTok downloads.** `yt-dlp` is faked. TikTok blocks datacenter IPs, so real downloads run only on the Windows box.
- **ffmpeg chunking for audio over 500 KB.** The fake download is 10 seconds of audio, so only the direct upload runs. The chunked path and `/api/whisper` chunk uploads are not driven by any journey.
- **Jina Reader, FXTwitter and YouTube oEmbed.** The `curl` wrapper answers these outside hosts and passes every other URL to the real `curl`.
- **Monitor `--force` API stubs.** The `monitor` journey's force runs replace `curl` with canned transcribe, analyze and Telegram responses, so they prove the script flow, not the local API. The polling run in the same journey drives the real local Worker through `/api/channels`, `/api/transcribe` and `/api/transcripts/<id>/analyze`; `queue-drain` covers the real `--force` hand-off.
- **Extension browser API and dashboard list.** The `extension` journey stubs the `chrome` API and the dashboard list when it evaluates `background.js`; its queue posts reach the running Worker.
- **Codex through `hax`.** `cli-learn` and `cli-lens` fake `hax` and `yt-dlp`, so they prove the CLI plumbing, not the learning output.
- **Telegram.** Notifications are off by default (`CHROMESCRIBE_TELEGRAM`). The `monitor` journey checks both the default no-send and the enabled send, and the pipeline `curl` wrapper answers Telegram if one is sent.
- **Windows TikTok drain task.** The `phone-share` journey queues full and short TikTok links through the API but no journey drains them; draining runs only on the Windows box.
- **The Android app.** It lives in its own repo. The `phone-share`, `android-updates` and `queue` journeys drive the API it calls.
- **Channel polling without our API stub.** The `monitor` journey stubs `lib/youtube_feed.py` and the YouTube Shorts check, pauses the active TikTok channels for the run, and drives the real `monitor.sh` polling loop against the local Worker: it reads `GET /api/channels?active=1`, transcribes one new upload through the real handlers and restores the paused channels. `queue-drain` covers the `--force` hand-off.

## Evidence

- Browser journeys save screenshots under `/tmp/cs-verify/proof/<feature>/`; every journey returns every check with its pass state and detail.
- `$S/cs-verify shot <path> <name> [--width N] [--height N]` saves one page to `proof/<name>-<width>.png` and prints its `/api/` calls with status plus console errors. 390 by 844 is the phone frame; 1280 by 800 is desktop.
- Thumbnails 404 locally because the seeded ids are not real YouTube or TikTok videos, so there is nothing for `/api/thumb/<videoId>` to cache; a real id fetches and caches in R2. That console error is expected.
- For a page change, proof is a phone screenshot from `shot` before and after the change, plus the journey that covers the changed control.
- For an action, the proof is the request, the response, the written row or file, and the page showing it.

Save proof outside the repo:

```bash
mkdir -p /tmp/chromescribe-proof
$S/cs-verify journey all > /tmp/chromescribe-proof/journeys.json
```

Attach screenshots to the ticket. Never commit them. A skipped journey, a deleted assertion, or a weaker check is a failure.

## Cleanup

`$S/cs-verify cleanup [--dry-run]` stops only the pid this tool recorded, then removes local D1 and R2 state, the generated config and the seed SQL. It never kills processes by name. Proof under `proof/` survives.

Run it after every local run, failed runs included. Check nothing leaked:

```bash
git status --short
```

## Helpers

`scripts/cs-verify` is the whole harness: launch, doctor, journey, select, shot and cleanup. `scripts/journeys.mjs` holds one journey function per feature. `scripts/fake-ai-entry.mjs` is the only fake inside our own code: it swaps `env.AI` and the outside Deepgram speech fetch and leaves the Worker as it ships. There is no package.json and no build step; the tool finds global `wrangler` and `playwright` through `npm root -g`.

## Features

`features/README.md` indexes 38 mapped features, and each file carries its own `paths:` globs and `journey:` id:

home and video pages, read aloud, X (Twitter) posts and videos, the phone and desktop layouts, the home keyboard shortcuts and command menu, home list scroll restoration, home pinned category clusters, home paged list loading, the home Shorts and TikToks tab, the article original link, the article reader, add video, queue, subscriptions, creator subscriptions from every video, reports and the public report page, stats, settings, the shared theme, access credentials, AI summaries and classification, the API login gate, the CLI query and channel commands, CLI learn and lens, `process.sh` and its Windows `process.bat` launcher, `queue.sh`, `monitor.sh`, adding a channel to `channels.txt` from the shell, summary repair, transcript backfill and category refine, backfilling a whole channel through `backfill_jimmyreilly.sh`, the extension, the phone share API, the Android app update API, and transcript updates through `PUT /api/transcripts/<id>` and `update_transcript.py`.

`tools/feature-map.test.js` fails when a page route, a `dashboard/public/*.html` file, a literal `/api/` route, an API module, a shell pipeline, a `cli/chromescribe` subcommand or a `cli/README.md` command is missing from the map, when a feature file lacks front matter or the four H2 sections, or when the README index drifts.

## Gotchas

- Master is protected: push a branch, open a PR with `Author model:` lines, and wait for the `pstack-verifier` verdict. It is the only required check. Never merge on FAIL.
- No code comments in any file, YAML and shell included. `node tools/strip-comments.mjs .` removes them.
- TikTok and live YouTube downloads do not work from a datacenter host. The shell journeys use stubs, and the real paths run on the Windows box.
- `queue.sh`, `process.sh` and `monitor.sh` read the API base from `CHROMESCRIBE_API`, default the workers.dev host. The `queue-drain`, `process` and monitor polling runs point it at the local instance and pass local API URLs to the real `curl`, stubbing only outside systems: `yt-dlp`, Jina Reader, FXTwitter, YouTube oEmbed, the YouTube feed, the YouTube Shorts check, Workers AI and Deepgram speech. The monitor `--force` runs stub `curl` for their API calls, as [monitor](./features/monitor.md) says.
- A second instance needs its own `CS_VERIFY_DIR` and `CS_VERIFY_PORT`. Two runs sharing one state directory corrupt each other.
- The real seed writes about 230 MB of transcript markdown into the state directory. `cleanup` removes it.

pstack: 0.15.46

## Evals

`evals/planted-bug.md` records the verifier catching a planted bug with two model families and passing clean PRs, with the steps to rerun it.
