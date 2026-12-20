---
name: layout
journey: layout
paths:
  - dashboard/public/index.html
  - dashboard/public/transcript.html
---

# Phone and desktop layouts

The home and video pages switch layouts at phone and desktop widths. Phones get compact home rows, a search button, an overflow menu, a floating Add button, summary-first video tabs and a bottom navigation bar. Desktops get the header search box, Add button and overflow menu, five category chips plus More, card summaries and row actions, and the video summary beside the player with the top bar.

## Sub-features

- `desktop-home-header` shows the search pill, Add button and overflow menu in the header at 1280 by 800, and hides the phone controls and floating Add button.
- `desktop-home-list` shows five category chips plus More, card summaries, read times and row actions, and hides the sixth chip until the bar expands.
- `desktop-video` keeps the Summary and Transcript tabs, shows the summary column beside the video, and puts previous, next, Chat on Claude, Copy and the More menu in the top bar while hiding the bottom navigation.
- `phone-home` shows the search and menu buttons plus the floating Add button, hides the header actions and card actions, and renders compact rows with category and read time.
- `phone-home-search` opens the search pill from the phone search button.
- `phone-video` starts on the Summary tab, switches to the full transcript with the Transcript tab, shows the bottom Prev, Chat on Claude and Next bar, and keeps the rest in the phone menu.

## How to get to it (user POV)

- Open `/` at 390 by 844 on a phone: use the header search and menu buttons, the floating `+` button and compact rows; the category bar scrolls sideways.
- Open `/` at 1280 by 800 on a desktop: use the header search box, Add button and overflow menu, the first five category chips and More, and each card's summary and `⋮` actions.
- Open `/transcript.html?id=<id>` at 390 by 844: read the Summary tab, tap Transcript for the full text, use the bottom bar or the menu button.
- Open `/transcript.html?id=<id>` at 1280 by 800: use the tabs, the summary column beside the video and the top bar actions.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch --seed real` and `cs-verify doctor` are ok.
- `/` renders at least six category chips and one card; the newest transcript exists for the video page.

- **Phone home.** Run `cs-verify journey layout`. At 390 by 844 it requires `#mobileSearchBtn`, `#mobileMenuBtn` and `.fab` visible, `#headerMenu` and `#categoryExpand` hidden, and the first card with `.card-summary` and `.card-actions` hidden while `.card-readtime` is visible.
- **Phone search.** Clicking `#mobileSearchBtn` adds `search-open` to the body and shows the search pill; clicking it again closes it.
- **Phone Add.** Clicking `.fab` opens `#addModal`, and Escape closes it.
- **Desktop home.** At 1280 by 800 it requires `.search-pill`, `.add-btn` and `#headerMenu` visible, `#mobileSearchBtn`, `#mobileMenuBtn` and `.fab` hidden, `#categoryExpand` visible, exactly the first five category chips visible with the sixth hidden, and the first card with `.card-summary`, `.card-readtime` and `.card-actions` visible.
- **Phone video.** It opens `/transcript.html?id=<newest id>` at 390 by 844 and requires `#transcriptSide[data-tab="summary"]`, `#mobileTabs` and `#navBar` visible, `#content` hidden and `#mobileSummary` visible. Clicking the Transcript tab shows `#content` and hides `#mobileSummary`. The bottom bar names Prev, Chat on Claude and Next. Clicking `#menuToggle` adds `menu-open` to `#pageHeader` and shows `#morePanel`.
- **Desktop video.** At 1280 by 800 it requires `#mobileTabs` visible, `#content` hidden until the Transcript tab is clicked, `#navBar` and `#menuToggle` hidden, `.nav-prev`, `.nav-next`, `.btn-chat` and the Copy button visible, and `#moreToggle` visible.
- **Proof.** `proof/layout/layout-phone-home.png`, `proof/layout/layout-desktop-home.png`, `proof/layout/layout-phone-video.png` and `proof/layout/layout-desktop-video.png`.

## Gotchas

- The home layout switches at 641px: widths up to 640 get the phone layout and widths from 641 use the desktop header and list. The video page switches at 769px: widths up to 768 get the phone tabs and bottom bar.
- The category chip labels include a count span; read the visible label from the chip text rather than assuming the first child text alone at every width.
- The desktop home card summary fills asynchronously after the content fetch, so assert its display mode or wait for its text before checking the lead line.
- The phone video page hides `#content` while the Summary tab is active; the full transcript appears only after choosing Transcript or pressing `t`.
- The phone header actions are hidden until `#menuToggle` adds `menu-open`, which exposes the Chat on Claude, Copy and More controls.
