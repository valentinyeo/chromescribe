---
name: home-scroll
journey: home-scroll
paths:
  - dashboard/public/index.html
---

# Home list scroll restoration

The home list remembers where the user was reading. Opening a transcript from a card click or from the keyboard selection saves the list's scroll offset in `sessionStorage`, and returning to `/` restores that offset once the grid has rendered, then clears the saved value.

## Sub-features

- `scroll-save-click` records `window.scrollY` when a user opens a card through its transcript link.
- `scroll-save-keyboard` records `window.scrollY` when the selected card is opened with `Enter` after `j` or `k` selection.
- `scroll-restore` restores the saved offset after the list renders again or returns through the back-forward cache.
- `scroll-fresh` disables native scroll restoration with `history.scrollRestoration = "manual"` so a fresh visit starts at the top.

## How to get to it (user POV)

- Open `/`, scroll down the list, choose a transcript, then use the browser Back button: the list returns to the same position.
- Press `j` or `k` to select a card, press `Enter` to open it, then go back: the list returns to the same position.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- `/` renders at least two cards at 390 by 844.

- **Click path.** Run `cs-verify journey home-scroll`. The journey opens `/`, requires `history.scrollRestoration` to be `manual`, scrolls to 1200px and clicks a card link in the viewport. On the transcript page `sessionStorage["cs-list-scroll"]` must match the saved offset.
- **Back restores.** The journey goes back to `/`, waits for the grid and requires `window.scrollY` to match the saved offset within 2px, with `sessionStorage["cs-list-scroll"]` cleared.
- **Keyboard path.** The journey presses `j` to select a card, scrolls to 700px, presses `Enter`, and requires the saved offset on the transcript page. Going back restores that offset as well.
- **Fresh visit.** Clearing the key and opening `/` again lands at `window.scrollY === 0`.

## Gotchas

- The list hydrates asynchronously, so the restore waits for the first grid render; assert after the cards exist, not immediately after navigation.
- The saved value is per-tab `sessionStorage`. Keep the journey in one browser context and do not clear storage between opening the transcript and going back.
- The home page fetches the whole library in the background on the real seed; wait for `#videoGrid .card` rather than a fixed delay.
- The restore removes the stored key after applying it, so a fresh load does not jump back to an old position.
