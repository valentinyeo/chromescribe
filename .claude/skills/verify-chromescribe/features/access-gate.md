---
name: access-gate
journey: access-gate
paths:
  - dashboard/src/access-gate.mjs
  - dashboard/src/index.ts
  - dashboard/wrangler.toml
---

# API login gate

When `CHRO10_API_GATE` is `"1"`, the Worker checks the Cloudflare Access JWT on every non-OPTIONS `/api/*` request before routing. A missing audience `ACCESS_AUD` or a token that fails signature, issuer, audience or expiry checks gets a JSON 401; valid logins pass. API responses send no CORS headers, and `/reports/<id>` stays outside the gate.

## Sub-features

- `gate-off` lets every `/api/*` request pass without a token when the switch is off.
- `gate-required` answers 401 `{"success":false,"error":"Login required"}` with `cache-control: no-store` when the switch is on and `Cf-Access-Jwt-Assertion` is missing.
- `gate-verify` verifies an RS256 token against the Access team certificates and requires a matching `aud`, issuer, unexpired `exp` and `ACCESS_AUD`; forged, expired, foreign, malformed and missing-audience logins are refused.
- `gate-no-cors` sends no `Access-Control-Allow-Origin` header, including on OPTIONS.
- `gate-public-reports` leaves `/reports/<id>` reachable without an API login.

## How to get to it (user POV)

- Open the dashboard in a browser signed in to Cloudflare Access; `/api/*` calls carry the Access session and the browser's `Cf-Access-Jwt-Assertion` header.
- An API client without a valid Access login receives 401 and must sign in or send the Access service headers.
- A reader opens a shared `/reports/<id>` link without signing in.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` runs the local Worker with `CHRO10_API_GATE=0`, so the local HTTP instance cannot produce a 401 from a missing or forged login.
- `dashboard/wrangler.toml` carries the production switch, and `dashboard/test/access-gate.test.mjs` signs real RS256 tokens for every gate branch.

- **Local gate off.** Run `cs-verify journey access-gate`. `GET /api/transcripts?limit=1` answers 200 with `success: true` and no `Access-Control-Allow-Origin` header.
- **Preflight.** `OPTIONS /api/transcripts` answers 204 with `Allow: GET, POST, PUT, PATCH, DELETE, OPTIONS` and no `Access-Control-Allow-Origin` header.
- **Production switch.** `dashboard/wrangler.toml` contains `CHRO10_API_GATE = "1"`.
- **Gate logic.** The journey runs `node --test dashboard/test/access-gate.test.mjs`, which proves the 401 without a login, a valid signed login allowed, forged, expired, foreign and malformed tokens refused, missing `ACCESS_AUD` refused, certificate failure refused, and the public report route left open.
- **Production gate.** `tools/live-check.mjs --require-login` refuses anonymous API calls and checks the service key gets in after deploy.

## Gotchas

- The local launch deliberately sets `CHRO10_API_GATE=0`, so no journey hits a 401 from the running local Worker; the unit suite drives the gate branches with generated keys and the deploy live check verifies the real Cloudflare Access gate.
- `OPTIONS` requests return 204 before the gate runs, so a preflight is answered without a login even when the gate is on; the gate file's local preflight check runs with the switch off.
- `ACCESS_AUD` is a Worker secret that is not in the repo; a production deploy with it missing refuses every login.
- The Worker checks the assertion header that Cloudflare Access adds after the edge login; service tokens pass at the edge and the Worker still verifies the assertion when the gate is on.
- No CORS headers are sent, so only same-origin dashboard pages may call the API.
