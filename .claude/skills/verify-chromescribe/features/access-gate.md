---
name: access-gate
journey: access-gate
paths:
  - dashboard/src/access-gate.mjs
  - dashboard/src/index.ts
  - dashboard/wrangler.toml
---

# API access gate

The Worker checks the Cloudflare Access login itself for every `/api/*` call when `CHRO10_API_GATE` is `1`. A caller without a valid Access JWT gets `401 {"success":false,"error":"Login required"}` with `cache-control: no-store`, while the public `/reports/<id>` pages stay open.

## Sub-features

- `gate-switch` lets every request through when `CHRO10_API_GATE` is not `1`, and checks the login only when it is `1`.
- `gate-refuse` answers a request with no `Cf-Access-Jwt-Assertion` header with the 401 JSON and no caching.
- `gate-accept` lets a valid RS256 Access JWT through when its `aud` matches `ACCESS_AUD` and its `iss` is the Access team domain.
- `gate-reject` refuses a forged signature, an expired login, a foreign audience or issuer, an unknown key id, a non-RS256 algorithm and a malformed token.
- `gate-audience` refuses everyone while `ACCESS_AUD` is unset, so a missing secret cannot fail open.
- `gate-reports-open` leaves `/reports/<id>` outside the gate so a shared report link needs no login.

## How to get to it (user POV)

- Open any page while signed in to Cloudflare Access; the page's `/api/*` calls carry the Access session and are served.
- Call `https://chromescribe.yeoux.net/api/transcripts` from a signed-out client: the answer is the 401 JSON, not a transcript list.
- Open a shared `https://chromescribe.yeoux.net/reports/<id>` link with no login: the report page loads.
- The Android app and the CLI send the Access session or service token, so both reach the API.

## Driving it with cs-verify

Preconditions:

- `cs-verify launch` and `cs-verify doctor` are ok.
- Launch sets `CHRO10_API_GATE=0` so the seeded app answers every journey; the production `dashboard/wrangler.toml` sets it to `1`.
- The journey imports the real `dashboard/src/index.ts` and `dashboard/src/access-gate.mjs`, and generates an RSA key pair so no Access token or real audience is needed.

- **Live pass-through.** Run `cs-verify journey access-gate`. `GET /api/transcripts` on the launched instance returns 200 with `success: true`, which records the launch's gate-off setting.
- **Refusal through the real Worker.** The journey calls the imported Worker's `fetch` with `{CHRO10_API_GATE: '1', ACCESS_AUD: 'journey-audience'}` and no login header. The response must be 401 with `Login required` and `cache-control: no-store`.
- **Bad header.** The same Worker call with `Cf-Access-Jwt-Assertion: not.a.jwt` must also be 401.
- **Valid login.** The journey signs an RS256 JWT with `aud`, `iss` from `ACCESS_TEAM_DOMAIN` and a future `exp`, and passes it with an injected key fetch. `accessGate` must return `null` and `verifyAccessJwt` must return `true`.
- **Rejections.** A forged signature, an expired login, a foreign audience, a foreign issuer, an unknown key id, `alg: none` and a malformed token must each be refused with 401.
- **Missing audience.** The valid login must be refused when the env has the switch on and no `ACCESS_AUD`.
- **Reports stay open.** A `/reports/abcdefabcdef` request with the gate on and an empty R2 answers 404, not 401.
- **Proof.** `proof/access-gate/access-gate.json` records the live status, the refusal body, the accepted login and every rejection, without keys or tokens.

## Gotchas

- The launched instance runs with the switch off, so no live request can show the refusal; the journey states that and drives the real Worker `fetch` with the switch on instead.
- `fetchAccessKeys` fetches the real Access team certificate endpoint. The journey injects a generated key so no network call and no real audience are used.
- The real Cloudflare Access login and the production audience tag cannot be produced locally. `dashboard/test/access-gate.test.mjs` covers the same logic, and every deploy runs `tools/live-check.mjs --require-login`.
- A missing `ACCESS_AUD` refuses every caller instead of failing open; the deploy live check then fails.
- The Worker sends no CORS headers, so a cross-origin page cannot call the API even with a login.
- Never write a real service token, Access cookie or production audience into proof.
