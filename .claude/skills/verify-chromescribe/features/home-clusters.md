---
name: home-clusters
journey: home-clusters
paths:
  - dashboard/public/index.html
---

# Home pinned category clusters

The home page pins four cross-cutting cluster chips before the generated categories: AI, Health, Russia and SEO. Each cluster matches transcripts by channel, category, title, tags or content keywords rather than a single category value, shows a count, filters the grid when selected, and joins the category keyboard cycle.

## Sub-features

- `clusters-pinned` pins All, AI, Health, Russia and SEO as the first five category chips ahead of the category API chips.
- `clusters-match-ai` matches AI tools, coding, technology and related channel, category or content terms.
- `clusters-match-health` matches health, nutrition, medicine, sleep, fitness and related channel terms.
- `clusters-match-russia` matches Russia, Ukraine and related geopolitical terms.
- `clusters-match-seo` matches SEO, keywords, backlinks, SERP and organic search terms.
- `clusters-filter` filters the cards and reports `N of M videos` when a cluster chip is active.
- `clusters-cycle` cycles All and the four clusters with the `[` and `]` keys.

## How to get to it (user POV)

- Open `/` and choose the `AI`, `Health`, `Russia` or `SEO` chip in the category bar.
- Choose `All` to return to the full library.
- Press `]` or `[` on the home page to move through All, AI, Health, Russia and SEO.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The journey creates four scratch articles whose titles contain the AI, Health, Russia and SEO terms and deletes them at the end.

- **Pinned chips.** Run `cs-verify journey home-clusters`. At 1280 by 800 the first five `#categoryChips .category-chip` labels must read `All`, `AI`, `Health`, `Russia`, `SEO` in that order.
- **Filter and count.** For each cluster the journey clicks its chip, requires the chip to carry `active`, requires `#stats` to start with the chip's count and ` of `, and requires the matching scratch card title in the grid.
- **Return to All.** Clicking `All` restores the full library count.
- **Keyboard cycle.** After blurring the page focus, `]` selects AI, Health, Russia, SEO and then All in order; `[` from All wraps to SEO.
- **Proof.** `proof/home-clusters/clusters-ai.png` shows the AI chip active with its filtered card.

## Gotchas

- Cluster matching is client-side and reads the merged library after the background pages land, so wait for `#stats` to show the API total before checking counts.
- A cluster can overlap a generated category; the active chip id is an internal sentinel such as `__health__`, while the visible label is the user-facing name.
- The chip counts are hidden at phone width by CSS, though the text remains in the DOM; this journey runs at 1280 by 800.
- `[` and `]` only act when focus is outside an input or the Add form.
- The keyboard cycle includes the pinned clusters only, not the generated category chips.
- The scratch articles are deleted in the journey's `finally` block so reruns keep the seed intact.
