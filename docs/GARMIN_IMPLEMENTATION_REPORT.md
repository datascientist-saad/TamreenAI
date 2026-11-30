# Garmin Integration — Implementation Report

## 1. Existing architecture findings

Tamreen AI is a Next.js 16 App Router app with Supabase Auth/RLS, deterministic training engine (`src/services/training/engine.ts`), readiness scoring, WHOOP/Strava OAuth patterns, manual health measurements, nutrition targets, events/race prep, AI coach, and live camera training.

Wearables already had a stub `WearableProvider` list and production WHOOP/Strava modules. `wearable_connections` and `readiness_scores` existed. Garmin was explicitly disconnected.

## 2. Changes made

- Wearable-agnostic core contracts, metric registry, crypto/PKCE, source priority
- Official Garmin OAuth2 PKCE + Personal API mode (isolated)
- Push/ping webhook ingestion with idempotent dedupe
- Normalized daily/sleep/activity/HRV/user-metrics upserts
- Baselines, Tamreen Readiness Score, cross-sport training load, activity matching, workout export conversion, FIT header/JSON details
- AI coach tools + adaptation/nutrition/live-bridge integrations
- UI: Connected Devices, home Garmin strip, activity detail, metric detail, export button
- Migration applied to Supabase project `TamreenAI-Hybrid`
- Tests for Garmin modules (16 passing)

## 3. New files created

See `src/services/wearables/{core,garmin,processing,integrations}/`, `src/features/garmin/`, `src/app/api/garmin/**`, `src/app/(app)/devices`, `src/app/(app)/activities/[id]`, `src/app/(app)/health/metrics/[slug]`, `docs/GARMIN_*.md`, migration `20261129010000_garmin_wearable_intelligence.sql`.

## 4. Existing files modified

`.env.example`, `docs/ENV.md`, `package.json`, `providers.ts`, home/settings/more/train pages, `queries.ts`, `actions.ts` (askCoach tools), devices list.

## 5. Database migrations

`supabase/migrations/20261129010000_garmin_wearable_intelligence.sql` — additive tables/columns/RLS + metric definitions. Applied via Supabase MCP.

## 6. New backend endpoints

- `GET /api/garmin/connect` — OAuth PKCE start
- `GET /api/garmin/callback` — OAuth callback
- `POST|GET /api/garmin/webhook` — Garmin push/ping
- `POST|GET /api/garmin/personal` — Personal API link (dev)

## 7. Integration services

Garmin auth/client/sync/webhooks/training/normalization/capabilities; baselines; readiness; training-load; matching; FIT; adaptation; nutrition; AI tools; live bridge.

## 8. Garmin metrics verified as accessible (code + docs)

Implemented normalization/storage paths for dailies (steps, RHR, Body Battery, stress, calories, SpO₂, respiration), sleeps (stages, score, overnight HRV), activities (run/bike/swim/strength + common fields), HRV summaries, user metrics (VO₂ max, fitness age). **Not verified against a live approved Garmin app in this environment.**

## 9. Unavailable / pending authorization

- Historical backfill on Starter (Enterprise/Personal pathways)
- Garmin Training Readiness when device/API omit it (never fabricated; Tamreen Readiness is separate)
- Workout export until Training API + `GARMIN_WORKOUT_EXPORT_ENABLED`
- True live streaming until Companion SDK on native
- Full binary FIT SDK decode (header + JSON details only)
- Courses API end-to-end UI
- Connect IQ watch app (architecture only)

## 10–12. Env / credentials / blockers

See `.env.example` and `docs/GARMIN_INTEGRATION.md`. Required from you:

1. Garmin Connect Developer app Client ID/Secret (and approval)
2. `WEARABLE_TOKEN_ENCRYPTION_KEY` (16+)
3. Webhook secret + public HTTPS webhook registration
4. Optional Personal API key for your account
5. Training API approval for export; Companion SDK for live

## 13. Tests

`npx tsx --test src/services/wearables/garmin.test.ts` — **16/16 pass**. Full suite includes this file via `npm test`.

## 14. Device verification

**Not performed** — no Garmin credentials/device in this environment. Do not treat mocked data as production success.

## 15. Security considerations

Encrypted tokens, RLS, server-only secrets, webhook auth, consent records, no password collection, AI tools scoped + untrusted-data framing. Legal/PDPL/Garmin licensing still need human review.

## 16. Remaining limitations

Push requires deployed HTTPS + Garmin portal config. Starter has no historical pull. Live “Live” indicator only when SDK stream is fresh. Camera continues without wearables.

## 17–19. Deploy / connect / verify

1. Deploy with env flags
2. Apply migrations
3. Register redirect + webhook
4. Connect via `/devices`
5. Sync Garmin device → confirm webhook rows → home strip + activities

## 20. Future improvements

Official FIT SDK; native Companion SDK bridge; Courses UI; admin sync health dashboard; deeper race-day Garmin result matching; automatic adaptation job worker.
