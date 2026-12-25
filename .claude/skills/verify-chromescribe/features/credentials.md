---
name: credentials
journey: credentials
paths:
  - .env.chromescribe.example
  - lib/cf_access.sh
  - cf_access.py
  - cli/chromescribe
  - cli/lenses.py
  - process.sh
  - queue.sh
  - monitor.sh
  - upload_article.py
  - update_transcript.py
  - backfill_jimmyreilly.sh
  - backfill_summaries.sh
  - backfill_summarize.sh
  - backfill_classify.sh
  - refine_category.sh
---

# Access credentials

The CLI and the shell and Python helpers authenticate to the Cloudflare Access-protected API with `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`. The scripts prefer the environment, then the `yeo-key` vault reader, then a gitignored `.env.chromescribe` file; the CLI prefers `yeo-key` first and falls back to the environment.

## Sub-features

- `creds-env` keeps both environment values when present, with no vault or file lookup.
- `creds-vault` uses `yeo-key "<item>" CF_ACCESS_CLIENT_ID|CF_ACCESS_CLIENT_SECRET` for missing keys in `lib/cf_access.sh` and `cf_access.py`; the item defaults to `Chromescribe Access` and `CHROMESCRIBE_KEY_ITEM` overrides it there. The CLI always reads the fixed `Chromescribe Access` item.
- `creds-file` reads `.env.chromescribe` or `CHROMESCRIBE_ENV_FILE` only after environment and vault, filling only keys still missing.
- `creds-cli` lets the `chromescribe` CLI run `CHROMESCRIBE_YEO_KEY` (default `yeo-key`, empty disables the vault reader) and replaces both environment values only when the vault returns both.
- `creds-refuse` makes the bash and Python helpers exit non-zero before any request when a key is missing, names the key and its sources, and never prints a secret or vault diagnostic.

## How to get to it (user POV)

- Export `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` when running `cli/chromescribe`, `process.sh`, `queue.sh`, `monitor.sh`, the backfill scripts, `update_transcript.py` or `upload_article.py`.
- Put the two keys in the 1Password item `Chromescribe Access` read by `yeo-key`, or point `CHROMESCRIBE_KEY_ITEM` at another item for the scripts.
- Copy `.env.chromescribe.example` to the gitignored `.env.chromescribe` as the last-resort file for scripts.
- Set `CHROMESCRIBE_YEO_KEY=` to make the CLI use the environment instead of the vault reader.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The journey creates a stub `yeo-key`, a stub `curl` wrapper that logs headers and passes the request to the real local API, an env file and a throwaway HOME under `proof/credentials/stub/credentials/`.
- All values are fake; no request reaches the live site or a real vault.

- **Script environment wins.** Run `cs-verify journey credentials`. Sourcing `lib/cf_access.sh` with both environment values set prints those values and records zero `yeo-key` calls even when the vault and file are present.
- **Script vault fills only missing keys.** With only the environment ID set, the secret comes from `yeo-key` for `Chromescribe Access` and the recorded call is only for `CF_ACCESS_CLIENT_SECRET`; a custom `CHROMESCRIBE_KEY_ITEM` is passed as the first argument.
- **File is the last resort.** With an empty environment and a failing `yeo-key`, the helper still gets both keys from `CHROMESCRIBE_ENV_FILE` without leaking the vault's stderr.
- **Python helper matches.** `cf_access.py` keeps environment values first and falls back to `CHROMESCRIBE_ENV_FILE` when the vault reader fails.
- **CLI vault priority.** `chromescribe channels --json` with a stale environment pair and a working vault reader sends the vault pair in `CF-Access-Client-Id` and `CF-Access-Client-Secret` headers to the local Worker.
- **CLI disabled vault.** Re-running with `CHROMESCRIBE_YEO_KEY=` sends the environment pair instead.
- **Refusal.** Running the bash helper with both keys absent and a failing vault reader exits non-zero with `CF_ACCESS_CLIENT_ID is required` in stderr, no private vault diagnostic, and no output secret.
- **Proof.** `proof/credentials/credentials.json` records every helper result, header log and vault call.

## Gotchas

- The CLI order differs from the scripts: `cli/chromescribe` calls `CHROMESCRIBE_YEO_KEY` first and replaces both environment values only when the vault returns both, while `lib/cf_access.sh` and `cf_access.py` keep environment values and fill only missing keys from the vault.
- The CLI never reads `.env.chromescribe`, does not pre-check for missing keys, and ignores `CHROMESCRIBE_KEY_ITEM`; `cli/README.md` documents only the environment variables and says credentials never come from files.
- `CHROMESCRIBE_YEO_KEY=` disables the CLI vault lookup. The local journeys set it empty so no real 1Password call can run.
- `lib/cf_access.sh` sources the env file with shell syntax, so values may use `export KEY="value"`; `cf_access.py` parses lines and supports `export`, quotes and comments.
- The local launch runs with `CHRO10_API_GATE=0`, so the journeys prove which credentials are sent, not a live login or vault item. Never use real service keys here.
