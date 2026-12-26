---
name: add-channel
journey: add-channel
paths:
  - add_channel.sh
  - add_channel.bat
  - channels.txt
---

# Add a channel from the shell

`add_channel.sh` appends a YouTube channel id or a TikTok profile to `channels.txt`, the offline list `monitor.sh` reads when `GET /api/channels?active=1` fails. `add_channel.bat` runs the same script from Windows through Git Bash or WSL.

## Sub-features

- `add-youtube` appends `UC... # @handle (Name)` for a UC channel id and refuses an id already in the file.
- `add-tiktok` accepts `tiktok:@handle`, `@handle` or a `tiktok.com/@handle` URL, writes `tiktok:@handle`, and warns that the first monitor run seeds the backlog.
- `add-reject` refuses anything else with exit 1 and the expected id shape.
- `add-windows` finds `bash.exe` and runs `add_channel.sh`, falling back to `wsl.exe`.

## How to get to it (user POV)

- Run `bash add_channel.sh UC... [@handle] [name]` to add a YouTube channel to the offline list.
- Run `bash add_channel.sh https://www.tiktok.com/@someone` to add a TikTok profile.
- Run `add_channel.bat UC... @handle "Name"` from a Windows shell.

## Driving it with cs-verify

Preconditions:

- The journey needs no running Worker; it copies `add_channel.sh` into a proof directory so the repository's `channels.txt` is untouched.
- `cs-verify launch` and `cs-verify doctor` are still ok, because every journey runs through the one launched instance.

- **YouTube.** Run `cs-verify journey add-channel`. The journey runs `add_channel.sh UCjourneyaddchannel000 @journey "Journey Channel"` in the copy and requires exit 0, `Added:` on stdout, and the exact `UCjourneyaddchannel000 # @journey (Journey Channel)` line in the copy's `channels.txt`.
- **Duplicate.** The same command again must print `Already watching` and leave one line for that id.
- **TikTok.** A `https://www.tiktok.com/@journeylens` run must exit 0, write `tiktok:@journeylens # @journeylens`, and print the backlog note.
- **Refuse.** `add_channel.sh not-a-channel` must exit 1 and print `Not a channel id`.
- **Windows wiring.** The journey reads `add_channel.bat` and requires it to call `add_channel.sh` and name the `wsl.exe` fallback.
- **Proof.** `proof/add-channel/add-channel.json` records every command, its exit code and the written `channels.txt`.

## Gotchas

- The script changes into its own directory, so a copy writes a copy-local `channels.txt`; running it from the repository root edits the tracked file.
- `channels.txt` is only the fallback. The subscriptions page and `POST /api/channels` are the live path, and `monitor.sh` prefers the API.
- A duplicate check is case-insensitive and matches anywhere in the file, so it also catches a handle that appears on another line.
- `add_channel.bat` needs Git Bash or WSL; the Linux journey proves the bash script and the batch file's wiring, not a Windows run. Its WSL fallback hardcodes `/mnt/c/Users/valen/Documents/GitHub/chromescribe`, so only the Git Bash path is portable.
- The TikTok note is about monitoring, not this script: the first run marks the current backlog as processed and only new videos are transcribed.
- Product gap: the YouTube branch matches any argument starting with `UC` (`UC*)`) and does not validate the 24-character channel id shape, so a short `UC...` value is written to `channels.txt` instead of refused.
