# Garmin integration

Tamreen AI integrates Garmin through the **official Garmin Connect Developer Program** and, separately, the **Personal API** for single-account development.

## Architecture

- Wearable-agnostic contracts: `src/services/wearables/core/`
- Garmin provider: `src/services/wearables/garmin/`
- Intelligence: `src/services/wearables/processing/` (baselines, readiness, load, matching, FIT)
- Product integrations: `src/services/wearables/integrations/` (adaptation, nutrition, AI tools, live bridge)
- UI: `/devices`, home health strip, `/activities/[id]`, `/health/metrics/[slug]`

Existing WHOOP/Strava modules are unchanged. Training, recovery, nutrition, and AI consume **normalized** wearable data.

## Credentials you must provide

### Multi-user (production)

1. Apply at [Garmin Connect Developer Program](https://developer.garmin.com/gc-developer-program/overview/).
2. Create an app (Starter or Enterprise).
3. Configure OAuth redirect: `{origin}/api/garmin/callback`
4. Configure push endpoints to `{origin}/api/garmin/webhook` for health/activity types you are approved for.
5. Set environment variables (see `.env.example`):

| Variable | Required | Purpose |
| --- | --- | --- |
| `GARMIN_CLIENT_ID` | Yes | OAuth client id |
| `GARMIN_CLIENT_SECRET` | Yes | OAuth client secret (server only) |
| `WEARABLE_TOKEN_ENCRYPTION_KEY` | Yes (16+) | AES-GCM key for token ciphertext |
| `GARMIN_REDIRECT_URI` | Optional | Override callback URL |
| `GARMIN_WEBHOOK_SECRET` | Recommended | Shared secret / auth header for webhooks |
| `GARMIN_INTEGRATION_ENABLED` | Yes (`true`) | Feature flag |
| `GARMIN_WORKOUT_EXPORT_ENABLED` | Optional | Requires Training API approval |
| `GARMIN_LIVE_STREAMING_ENABLED` | Optional | Requires Companion SDK on native |

**Blocked until these exist:** OAuth connect, push ingest, workout export, live streaming.

### Personal API (your account only)

1. Garmin Connect → Personal API Key page → Create Key.
2. On **Vercel → Settings → Environment Variables** (Production + Preview), set:
   - `GARMIN_PERSONAL_MODE_ENABLED=true`
   - `GARMIN_PERSONAL_API_KEY=...`
   - Optional: `WEARABLE_TOKEN_ENCRYPTION_KEY` (16+ chars). If omitted, Tamreen derives encryption from the Personal API key.
   - Optional: `GARMIN_INTEGRATION_ENABLED=true` (auto-on when personal mode is configured)
3. Redeploy, then open `/devices` → **Link Personal API** (or `GET /api/garmin/personal`).
4. **Sync Now** pulls the last 14 days from official Personal endpoints (`personal.connectapi.garmin.com`): dailies, sleep, activities, HRV, VO2 Max. Tokens are raw JWTs (~24h); the server re-exchanges the API key when stale.

Personal mode is **not** multi-user commercial OAuth. Keep it isolated. Without the Vercel env vars above, the Link button will not appear (`?garmin=missing-config`).

## Official API notes (validated)

- OAuth 2.0 **PKCE**: authorize `https://connect.garmin.com/oauth2Confirm`, token `https://connectapi.garmin.com/di-oauth2-service/oauth/token`
- Starter Access: Activity, Health, Training, Courses — **push only**, historical backfill not included
- Enterprise: push or ping/pull, historical backfill options
- Personal API: pull for your own data; tokens ~24h; no refresh token — re-exchange API key
- Health Companion SDK / Connect IQ: designed as future native extensions; browser cannot access Companion SDK

## Connecting end-to-end

1. Apply migrations (includes `20261129010000_garmin_wearable_intelligence.sql`).
2. Configure env vars and set `GARMIN_INTEGRATION_ENABLED=true`.
3. Open Settings → Connected devices → Connect Garmin.
4. Complete Garmin consent (include historical export if you need backfill and your tier allows it).
5. Register webhook URL; wait for device sync → Garmin push.
6. Verify rows in `wearable_daily_summaries`, `wearable_sleep_sessions`, `wearable_external_activities`.
7. Home shows Garmin health strip; readiness uses available signals as **Tamreen Readiness Score** (never fabricated Garmin Training Readiness).

## Security

- Tokens encrypted at rest (`garmin_credentials`)
- RLS on all wearable tables
- Secrets never exposed to the client
- Webhook secret verification in production
- Consent recorded in `wearable_consents`; disconnect deregisters when possible

## Licensing / legal blockers (not claimed complete by this code alone)

- Commercial use requires Garmin program approval and terms acceptance
- Confirm AI processing restrictions before sending Garmin-derived fields to third-party LLMs
- Branding/attribution per Garmin guidelines
- Qatar PDPL and other applicable privacy laws still need legal review

## What is not claimed verified

- Live Companion SDK streaming on a physical watch (pending SDK access)
- Production push delivery against a real Garmin app approval
- Every proprietary metric on every device model
- Full binary FIT SDK decode (JSON activity details + FIT header validation are implemented; add official FIT SDK for deep samples)
