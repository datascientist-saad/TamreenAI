# Environment variables

Copy `.env.example` to `.env.local` for local development.

## Required for app boot

| Variable | Where | Purpose |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Client + server | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Client + server | Publishable / anon key only |

Never put the Supabase **service role** key in this app or in `NEXT_PUBLIC_*` variables.

## AI (optional)

| Variable | Where | Purpose |
| --- | --- | --- |
| `GROK_API` | Server | Groq API key (preferred). Alias also accepts `GROQ_API_KEY`. |
| `OPENAI_API_KEY` | Server | OpenAI fallback when Groq is unset |
| `OPENAI_MODEL` | Server | Optional model override |

If no AI key is set, plan generation and coaching use Tamreen’s deterministic rules and clearly labeled fallbacks. The app does not fabricate AI replies.

## Wearables (optional — preserve existing; not required for MVP health)

| Variable | Purpose |
| --- | --- |
| `WHOOP_CLIENT_ID` / `WHOOP_CLIENT_SECRET` / `WHOOP_TOKEN_SECRET` | WHOOP OAuth + token encryption |
| `WHOOP_REDIRECT_URI` | Optional redirect override |
| `STRAVA_CLIENT_ID` / `STRAVA_CLIENT_SECRET` / `STRAVA_TOKEN_SECRET` | Strava OAuth + token encryption |
| `STRAVA_REDIRECT_URI` | Optional redirect override |
| `GARMIN_CLIENT_ID` / `GARMIN_CLIENT_SECRET` | Garmin Connect Developer OAuth (PKCE) |
| `WEARABLE_TOKEN_ENCRYPTION_KEY` or `GARMIN_TOKEN_SECRET` | Encrypt Garmin tokens (16+ chars) |
| `GARMIN_REDIRECT_URI` | Optional; defaults to `{origin}/api/garmin/callback` |
| `GARMIN_WEBHOOK_SECRET` | Shared secret for `/api/garmin/webhook` |
| `GARMIN_INTEGRATION_ENABLED` | Must be `true` to enable OAuth connect |
| `GARMIN_WORKOUT_EXPORT_ENABLED` | Training API workout publish |
| `GARMIN_LIVE_STREAMING_ENABLED` | Companion SDK live streaming (native) |
| `GARMIN_PERSONAL_MODE_ENABLED` / `GARMIN_PERSONAL_API_KEY` | Personal API (own account only) |

See `docs/GARMIN_INTEGRATION.md` for connection steps and approval blockers. Manual health entry remains fully supported without Garmin.

## Auth (hosted Supabase)

Email/password users need **Manual linking** enabled so Profile → Connect Google works (`linkIdentity`).

1. Open [Authentication → Providers](https://supabase.com/dashboard/project/_/auth/providers)
2. Enable **Manual linking**
3. Keep Google provider enabled with the production redirect URLs

Local development mirrors this in `supabase/config.toml` via `enable_manual_linking = true`.

## Migrations

Apply SQL in `supabase/migrations` in filename order (or use linked Supabase CLI / MCP `apply_migration`). This MVP adds `20261111120000_mvp_health_nutrition_prefs.sql` after the Strava credentials migration.
