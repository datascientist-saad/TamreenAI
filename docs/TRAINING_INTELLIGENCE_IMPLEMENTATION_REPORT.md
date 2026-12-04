# Tamreen AI — Workout Logging, Frequency & Cross-Sport Intelligence

Implementation report for the enhancement work on prescribed workout logging, sport-specific training frequency, and unified cross-sport training intelligence.

## Summary of implemented functionality

- **Home / Train workout actions**: Scheduled workout cards expose contextual **Start Workout** and **Log Workout** (or Resume / View Results) without redesigning the home layout.
- **Prescribed logging**: Strength logger loads plan exercises with prescribed vs previous vs actual values; confirmation is required before suggested values count as actual. Quick post-workout log mode (`?mode=log`) supports “completed as prescribed”.
- **Progressive disclosure**: Logging detail adapts by **sport-specific experience** (beginner / intermediate / advanced), with expand/collapse and remembered detail preference per sport.
- **Onboarding — Your Training Routine**: New step collects per-sport experience + frequency (1–7 / every day / Let Tamreen decide), shared gym attendance for strength+bodybuilding, flexible/fixed/adaptive modes, and conflict explanations.
- **Frequency-aware planning**: Planner respects targets when present; missing prefs keep legacy behaviour. High gym attendance mixes strength, hypertrophy, stability, mobility, and recovery stimuli.
- **Cross-sport intelligence**: Muscle-group classification + conflict detection treats strength and bodybuilding as one recovery system and evaluates endurance interactions.
- **Recovery model**: Heuristic multi-dimensional load/recovery estimates with explicit confidence and disclaimer (not physiological measurements).
- **Post-log adaptation**: Completing a session can record normalized load and propose major plan reviews (pain / large load deltas) via existing recommendation workflow.
- **Wearables**: Existing Garmin matching reused; schema supports linking `wearable_activity_id` and duplicate prevention. No fabricated wearable data.

## Files created

| File | Role |
| --- | --- |
| `supabase/migrations/20261204120000_training_frequency_and_logging.sql` | Schema extensions + RLS |
| `src/services/training/frequency.ts` | Frequency prefs, validation, gym stimuli |
| `src/services/training/frequency.test.ts` | Frequency tests |
| `src/services/training/classification.ts` | Versioned exercise/activity classification |
| `src/services/training/classification.test.ts` | Classification tests |
| `src/services/training/cross-sport.ts` | Cross-sport conflict engine |
| `src/services/training/cross-sport.test.ts` | Conflict tests |
| `src/services/training/recovery-model.ts` | Normalized load + recovery estimates |
| `src/services/training/recovery-model.test.ts` | Recovery tests |
| `src/services/training/logging-disclosure.ts` | Progressive metric disclosure |
| `src/services/training/logging-disclosure.test.ts` | Disclosure tests |
| `src/services/training/adapt-after-log.ts` | Post-completion adaptation decisions |
| `src/services/training/adapt-after-log.test.ts` | Adaptation tests |
| `src/lib/workout-actions.ts` | Contextual Start/Log/Resume links |
| `src/lib/workout-actions.test.ts` | Action helper tests |
| `src/features/endurance/metric-disclosure.tsx` | Logging detail controls |
| `docs/TRAINING_INTELLIGENCE_IMPLEMENTATION_REPORT.md` | This report |

## Files modified

- `src/services/training/engine.ts` — frequency caps, cross-sport conflict merge, AthleteContext fields
- `src/services/training/engine.test.ts` — frequency + conflict expectations
- `src/server/actions.ts` — onboarding frequency persistence, planning context, post-log adaptation, duplicate log guard
- `src/server/queries.ts` — load frequency draft fields
- `src/features/onboarding/wizard.tsx` — Your Training Routine step
- `src/lib/onboarding-draft.ts` — draft shape
- `src/components/ui/workout-card.tsx` — dual actions + in-progress chip
- `src/features/dashboard/home-dashboard.tsx` — wire card actions (layout preserved)
- `src/features/strength/logger.tsx` — set grid, confirm-as-prescribed, progressive metrics, autosave
- `src/features/endurance/log-forms.tsx` — progressive disclosure + derived pace/speed
- `src/features/training/post-workout-feedback.tsx` — concise check-in + soreness/pain areas
- `src/app/(app)/train/[workoutId]/page.tsx` — start/log modes, sport experience
- `src/features/plan/model.ts` — `in_progress` label
- `package.json` — register new tests

## Database migrations

Apply `supabase/migrations/20261204120000_training_frequency_and_logging.sql` after existing migrations.

Adds / extends:

- `athlete_sports`: `target_sessions_per_week`, `frequency_mode`, `preferred_days`, `strict_availability`, `logging_detail`, `gym_objective`
- `athlete_profiles`: `gym_attendance_per_week`, `max_session_minutes`, `preferred_rest_days`
- `workouts.status`: includes `in_progress`
- `exercise_library`: muscle / stress classification columns + seed update
- `completed_workouts`: feedback fields, wearable link, unique planned/wearable indexes
- `recovery_estimates`, `session_load_records` (+ RLS)

**Backward compatible**: null frequency prefs preserve prior scheduling.

## Architectural decisions

1. **Extend, don’t fork**: Reused `workouts` / `workout_exercises` / `completed_*`, Garmin matching, readiness UI, event engines, and proposed-change workflow.
2. **Hybrid constraints**: Deterministic frequency validation, classification, load normalization, and conflicts; AI remains advisory inside those rails.
3. **Gym attendance ≠ stimulus**: Daily gym preference expands into mixed stimuli rather than seven maximal lifts.
4. **Prescribed vs actual**: Suggested/prefilled values stay unconfirmed until the athlete confirms sets or “completed as prescribed”.
5. **Conservative unknowns**: Missing metrics stay null; recovery estimates carry confidence + disclaimer.

## Workout logging improvements

- Home/Train cards: Start + Log (Resume when local draft exists; View Results when completed).
- Strength: table UX (Set / Previous / Weight / Reps / Done), forward-fill, rest timer, autosave draft, quick log mode.
- Endurance: essential-first forms; derived pace/speed/pace-per-100; remembered detail level.
- Duplicate prescribed logs blocked.

## Onboarding improvements

- Step **Your Training Routine** after benchmarks.
- Per-sport experience + frequency; shared gym attendance; triathlon discipline coordination; conflict messaging before plan build.
- Editable later via onboarding (existing settings path).

## Training frequency logic

- Modes: `fixed` | `flexible` | `adaptive` (default flexible).
- Capacity checks against available days × max sessions/day.
- `applyFrequencyCaps` / `expandTowardFrequencyTargets` in the planner.
- Null targets → legacy template picking unchanged.

## Cross-sport conflict methodology

1. Classify sessions via structured exercise/activity metadata (muscles, impact, eccentric, cardio, systemic).
2. Score primary/secondary muscle overlap across sports/methodologies.
3. Flag mechanical stacking, shoulder→swim, bike↔run quality proximity, systemic overload.
4. Allow low-intensity / recovery compatibility.
5. Merge with existing `findConflicts` heuristics.

## Recovery estimation methodology and limitations

- **Method**: `heuristic_v1` — normalized 0–100 dimensions from duration/RPE/sport demand/volume proxies; decay over ~5 days.
- **Not** a lab HRV/readiness measurement; UI disclaimer required.
- Low data → null dimensions + low confidence; scheduling stays conservative.
- Units are never naively summed across kg / km / watts.

## Adaptive scheduling behaviour

- After strength log: evaluate load delta / pain / partial completion.
- Minor → notification only.
- Major → pending `ai_recommendations` for athlete acceptance (existing UX).
- Event-day / taper rules unchanged and still take priority over frequency preferences.

## Tests performed and results

`npm test` — **207 passed, 0 failed** (includes new frequency, classification, cross-sport, disclosure, recovery, adaptation, workout-action, and updated engine tests).

`npx tsc --noEmit` — clean.

## Known limitations

- Endurance live “resume” mid-activity is still one-shot logging (strength drafts resume).
- `exercise_sets` prescribed rows are schema-ready but not fully written on every plan insert yet (exercise-level prescription remains primary).
- Recovery estimates are heuristics pending real-world calibration.
- Wearable auto-complete still depends on existing Garmin sync credentials/config in the environment.
- Full browser E2E of all 54 acceptance scenarios was not executed in this cloud run; unit/integration coverage targets the critical engines and helpers.
- `session_load_records` / `recovery_estimates` require the new migration to be applied on the target Supabase project.

## Outstanding issues

- Optional settings-only frequency editor (without full onboarding) not added; onboarding remains the editor.
- Court/field sports use the same disclosure/conflict framework with lighter specific metric packs.
- Major post-log adaptations notify/propose but do not auto-rewrite the week without acceptance.

## Environment variables / credentials

No new required env vars. Existing:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Optional: `OPENAI_API_KEY`, Garmin / WHOOP / Strava secrets as already documented in `README.md`

## Deployment instructions

1. Merge this branch.
2. Apply SQL migrations in order, including `20261204120000_training_frequency_and_logging.sql`.
3. Deploy the Next.js app as usual (`npm run build` / hosting pipeline).
4. Existing users keep plans; they can set frequencies via Onboarding when ready.
5. Verify Home shows Start/Log on today’s workout and that logging a prescribed strength session does not create duplicates.

## Assumptions disclosed

- “Elite” experience maps to advanced logging disclosure.
- Shared gym attendance splits stimulus roughly half strength / half bodybuilding when both sports are selected.
- Change thresholds (±20–35 systemic load points, pain, skip, partial) are engineering defaults, not clinically validated.
- Home visual hierarchy intentionally unchanged aside from contextual workout actions.
