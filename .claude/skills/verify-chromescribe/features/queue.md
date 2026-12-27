---
name: queue
journey: queue
paths:
  - dashboard/public/queue.html
  - dashboard/src/index.ts
  - dashboard/src/queue-lib.mjs
---

# Queue page

The queue page shows the share queue in four sections: In progress, Waiting, Failed and Done recently. A failed row offers Retry and Remove.

## Sub-features

- `queue-sections` lists In progress, Waiting, Failed and the last 30 Done recently rows.
- `queue-routing` marks each waiting row as running on the server or on the laptop.
- `queue-retry` moves a failed row back to Waiting.
- `queue-remove` deletes a failed row after a confirm.
- `queue-live` refreshes every 15 seconds while the tab is visible.
- `queue-reclaim`: a row left in progress by a crashed drainer returns to waiting after 30 minutes, or fails for the operator at the attempt limit

## How to get to it (user POV)

- Open `/queue.html` from any page header, from the More panel on a video, or directly.
- On a failed row choose `Retry` or `Remove`.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- The seed contains mixed queue states.

- **Create two rows.** Run `cs-verify journey queue`. The journey posts two YouTube links to `POST /api/queue`, then marks the second `failed` with reason `Journey failure reason` through `PUT /api/queue/<id>`.
- **Sections render.** The journey opens `/queue.html` and compares `#count` with `GET /api/queue/all?limit=200`. The Waiting section shows the first link and the Failed section shows the reason.
- **Routing label.** The waiting YouTube row carries `runs on the laptop`; an article row would carry `runs on the server`.
- **Retry writes.** The journey clicks the row's Retry button and waits for the link in `#pending`. `GET /api/queue/all` then reports `status: pending` for that row.
- **Remove confirms.** The journey marks a third scratch row failed, clicks its `Remove` button, accepts the confirm dialog, and requires the row to leave `#failed` and `GET /api/queue/all`. Seeded rows are not touched.
- **Proof.** `proof/queue/queue-phone.png` shows all four sections and `queue-after-retry.png` shows the row back in Waiting.

## Gotchas

- Retry has no confirm dialog; only Remove does. A dialog handler on Retry is harmless but misleading.
- The Remove step reloads the page after marking the scratch row failed, so the Failed section is rendered before the click rather than waiting for the 15 second poll.
- The page polls every 15 seconds. Wait for the rendered row, not a fixed sleep, or a poll may race the assertion.
- Rows created by the journey are deleted at the end, so reruns stay stable. A failed seeded row is not touched.
- A pending video id is unique. Posting the same link twice does not create a second pending row; the share journey covers that.
- The lease is `QUEUE_LEASE_SECONDS` (30 minutes) in `dashboard/src/queue-lib.mjs`, and the attempt limit is `QUEUE_MAX_ATTEMPTS` (2). `attempts` counts both claims and lease reclaims.
- `GET /api/queue` writes: it reclaims stale rows before it lists them.
