-- Garmin + wearable-agnostic intelligence layer.
-- Additive only: reuses wearable_connections, health_measurements, readiness_scores.
-- Does not drop existing tables or columns.

-- ---------------------------------------------------------------------------
-- Extend wearable_connections for richer sync / auth state
-- ---------------------------------------------------------------------------
alter table public.wearable_connections
  add column if not exists granted_scopes text[] not null default '{}',
  add column if not exists auth_expires_at timestamptz,
  add column if not exists last_sync_attempt_at timestamptz,
  add column if not exists last_error text,
  add column if not exists sync_status text not null default 'idle'
    check (sync_status in ('idle', 'syncing', 'partial', 'failed', 'awaiting_push')),
  add column if not exists capabilities jsonb not null default '{}'::jsonb,
  add column if not exists mode text not null default 'oauth'
    check (mode in ('oauth', 'personal', 'sdk')),
  add column if not exists consent_version text,
  add column if not exists metadata jsonb not null default '{}'::jsonb;

comment on column public.wearable_connections.mode is
  'oauth = multi-user Connect Developer Program; personal = single-account Personal API; sdk = native Companion SDK.';

-- Allow garmin in health_measurements.source
alter table public.health_measurements
  drop constraint if exists health_measurements_source_check;

alter table public.health_measurements
  add constraint health_measurements_source_check
  check (source in ('manual', 'whoop', 'garmin', 'strava', 'lab', 'estimate', 'device', 'tamreen', 'other'));

-- ---------------------------------------------------------------------------
-- Encrypted Garmin credentials (OAuth or personal-mode token material)
-- ---------------------------------------------------------------------------
create table if not exists public.garmin_credentials (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  access_token_ciphertext text not null,
  refresh_token_ciphertext text,
  token_expires_at timestamptz not null,
  refresh_token_expires_at timestamptz,
  scopes text not null default '',
  mode text not null default 'oauth' check (mode in ('oauth', 'personal')),
  garmin_user_id text,
  updated_at timestamptz not null default now()
);

comment on table public.garmin_credentials is
  'Encrypted Garmin OAuth or personal-mode tokens. Ciphertext is useless without WEARABLE_TOKEN_ENCRYPTION_KEY / GARMIN token secret.';

create trigger garmin_credentials_updated
  before update on public.garmin_credentials
  for each row execute function private.set_updated_at();

alter table public.garmin_credentials enable row level security;
alter table public.garmin_credentials force row level security;
revoke all on table public.garmin_credentials from anon, public;
grant select, insert, update, delete on table public.garmin_credentials to authenticated, service_role;

create policy garmin_credentials_select on public.garmin_credentials
  for select to authenticated using (user_id = (select auth.uid()));
create policy garmin_credentials_insert on public.garmin_credentials
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy garmin_credentials_update on public.garmin_credentials
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy garmin_credentials_delete on public.garmin_credentials
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Devices attached to a wearable connection
-- ---------------------------------------------------------------------------
create table if not exists public.wearable_devices (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.wearable_connections (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  device_uid text not null,
  device_name text,
  manufacturer text,
  model text,
  product_number text,
  software_version text,
  capabilities jsonb not null default '{}'::jsonb,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, provider, device_uid)
);

create index if not exists wearable_devices_user_idx on public.wearable_devices (user_id, provider);

alter table public.wearable_devices enable row level security;
alter table public.wearable_devices force row level security;
revoke all on table public.wearable_devices from anon, public;
grant select, insert, update, delete on table public.wearable_devices to authenticated, service_role;

create policy wearable_devices_select on public.wearable_devices
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy wearable_devices_insert on public.wearable_devices
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy wearable_devices_update on public.wearable_devices
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy wearable_devices_delete on public.wearable_devices
  for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Sync jobs / webhook inbox
-- ---------------------------------------------------------------------------
create table if not exists public.wearable_sync_jobs (
  id uuid primary key default gen_random_uuid(),
  connection_id uuid references public.wearable_connections (id) on delete set null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  job_type text not null,
  status text not null default 'queued'
    check (status in ('queued', 'running', 'succeeded', 'failed', 'dead')),
  attempt_count integer not null default 0,
  idempotency_key text not null,
  scheduled_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz,
  error_sanitized text,
  payload_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (provider, idempotency_key)
);

create index if not exists wearable_sync_jobs_status_idx
  on public.wearable_sync_jobs (status, scheduled_at)
  where status in ('queued', 'running', 'failed');

create index if not exists wearable_sync_jobs_user_idx
  on public.wearable_sync_jobs (user_id, created_at desc);

alter table public.wearable_sync_jobs enable row level security;
alter table public.wearable_sync_jobs force row level security;
revoke all on table public.wearable_sync_jobs from anon, public;
grant select, insert, update, delete on table public.wearable_sync_jobs to authenticated, service_role;

create policy wearable_sync_jobs_select on public.wearable_sync_jobs
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy wearable_sync_jobs_mutate on public.wearable_sync_jobs
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table if not exists public.wearable_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  event_type text not null,
  garmin_user_id text,
  user_id uuid references public.profiles (id) on delete set null,
  dedupe_key text not null,
  processing_status text not null default 'received'
    check (processing_status in ('received', 'queued', 'processed', 'failed', 'ignored')),
  attempt_count integer not null default 0,
  error_sanitized text,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, dedupe_key)
);

create index if not exists wearable_webhook_events_status_idx
  on public.wearable_webhook_events (processing_status, received_at);

alter table public.wearable_webhook_events enable row level security;
alter table public.wearable_webhook_events force row level security;
revoke all on table public.wearable_webhook_events from anon, public;
grant select on table public.wearable_webhook_events to authenticated;
grant select, insert, update, delete on table public.wearable_webhook_events to service_role;

create policy wearable_webhook_events_select on public.wearable_webhook_events
  for select to authenticated
  using (user_id is not null and (select private.can_read_athlete(user_id)));

-- ---------------------------------------------------------------------------
-- Consents
-- ---------------------------------------------------------------------------
create table if not exists public.wearable_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  consent_version text not null,
  scopes text[] not null default '{}',
  granted_at timestamptz not null default now(),
  withdrawn_at timestamptz,
  metadata jsonb not null default '{}'::jsonb
);

create index if not exists wearable_consents_user_idx on public.wearable_consents (user_id, provider, granted_at desc);

alter table public.wearable_consents enable row level security;
alter table public.wearable_consents force row level security;
revoke all on table public.wearable_consents from anon, public;
grant select, insert, update, delete on table public.wearable_consents to authenticated, service_role;

create policy wearable_consents_rw on public.wearable_consents
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Normalized daily health summaries (provider-agnostic)
-- ---------------------------------------------------------------------------
create table if not exists public.wearable_daily_summaries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  summary_day date not null,
  timezone_offset text,
  steps integer,
  distance_m numeric,
  active_minutes integer,
  intensity_minutes integer,
  sedentary_seconds integer,
  floors_climbed numeric,
  elevation_gain_m numeric,
  active_calories numeric,
  bmr_calories numeric,
  total_calories numeric,
  resting_heart_rate integer,
  min_heart_rate integer,
  max_heart_rate integer,
  avg_heart_rate integer,
  body_battery_charged integer,
  body_battery_drained integer,
  body_battery_highest integer,
  body_battery_lowest integer,
  stress_avg numeric,
  stress_max numeric,
  spo2_avg numeric,
  respiration_avg numeric,
  raw_classification text not null default 'provider'
    check (raw_classification in ('provider', 'derived', 'manual')),
  data_quality text not null default 'unknown'
    check (data_quality in ('high', 'medium', 'low', 'unknown', 'partial')),
  synced_at timestamptz not null default now(),
  provider_summary_id text,
  payload_meta jsonb not null default '{}'::jsonb,
  unique (user_id, provider, summary_day)
);

create index if not exists wearable_daily_summaries_user_day_idx
  on public.wearable_daily_summaries (user_id, summary_day desc);

alter table public.wearable_daily_summaries enable row level security;
alter table public.wearable_daily_summaries force row level security;
revoke all on table public.wearable_daily_summaries from anon, public;
grant select, insert, update, delete on table public.wearable_daily_summaries to authenticated, service_role;

create policy wearable_daily_summaries_select on public.wearable_daily_summaries
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy wearable_daily_summaries_mutate on public.wearable_daily_summaries
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Sleep sessions
-- ---------------------------------------------------------------------------
create table if not exists public.wearable_sleep_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  provider_sleep_id text not null,
  sleep_day date not null,
  start_at timestamptz,
  end_at timestamptz,
  duration_seconds integer,
  deep_seconds integer,
  light_seconds integer,
  rem_seconds integer,
  awake_seconds integer,
  sleep_score numeric,
  sleep_quality text,
  interruptions integer,
  average_respiration numeric,
  average_spo2 numeric,
  average_stress numeric,
  average_heart_rate integer,
  overnight_hrv_ms numeric,
  is_nap boolean not null default false,
  data_quality text not null default 'unknown',
  synced_at timestamptz not null default now(),
  payload_meta jsonb not null default '{}'::jsonb,
  unique (user_id, provider, provider_sleep_id)
);

create index if not exists wearable_sleep_sessions_user_day_idx
  on public.wearable_sleep_sessions (user_id, sleep_day desc);

alter table public.wearable_sleep_sessions enable row level security;
alter table public.wearable_sleep_sessions force row level security;
revoke all on table public.wearable_sleep_sessions from anon, public;
grant select, insert, update, delete on table public.wearable_sleep_sessions to authenticated, service_role;

create policy wearable_sleep_sessions_select on public.wearable_sleep_sessions
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy wearable_sleep_sessions_mutate on public.wearable_sleep_sessions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- External activities (Garmin / other providers)
-- ---------------------------------------------------------------------------
create table if not exists public.wearable_external_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  provider_activity_id text not null,
  sport text not null default 'other',
  activity_type text,
  title text,
  started_at timestamptz not null,
  ended_at timestamptz,
  duration_seconds integer,
  moving_duration_seconds integer,
  distance_m numeric,
  elevation_gain_m numeric,
  elevation_loss_m numeric,
  avg_heart_rate integer,
  max_heart_rate integer,
  avg_speed_mps numeric,
  max_speed_mps numeric,
  avg_pace_sec_per_km numeric,
  avg_cadence numeric,
  avg_power_w numeric,
  normalized_power_w numeric,
  intensity_factor numeric,
  training_stress_score numeric,
  aerobic_training_effect numeric,
  anaerobic_training_effect numeric,
  calories numeric,
  steps integer,
  pool_length_m numeric,
  swim_stroke_count integer,
  swolf numeric,
  start_latitude numeric,
  start_longitude numeric,
  has_polyline boolean not null default false,
  fit_available boolean not null default false,
  matched_workout_id uuid references public.workouts (id) on delete set null,
  match_confidence numeric,
  match_status text not null default 'unmatched'
    check (match_status in ('unmatched', 'auto', 'confirmed', 'rejected', 'ambiguous')),
  completed_workout_id uuid references public.completed_workouts (id) on delete set null,
  duplicate_of_id uuid references public.wearable_external_activities (id) on delete set null,
  data_quality text not null default 'unknown',
  synced_at timestamptz not null default now(),
  payload_meta jsonb not null default '{}'::jsonb,
  unique (user_id, provider, provider_activity_id)
);

create index if not exists wearable_external_activities_user_started_idx
  on public.wearable_external_activities (user_id, started_at desc);
create index if not exists wearable_external_activities_match_idx
  on public.wearable_external_activities (user_id, match_status)
  where duplicate_of_id is null;

alter table public.wearable_external_activities enable row level security;
alter table public.wearable_external_activities force row level security;
revoke all on table public.wearable_external_activities from anon, public;
grant select, insert, update, delete on table public.wearable_external_activities to authenticated, service_role;

create policy wearable_external_activities_select on public.wearable_external_activities
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy wearable_external_activities_mutate on public.wearable_external_activities
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table if not exists public.wearable_activity_laps (
  id uuid primary key default gen_random_uuid(),
  activity_id uuid not null references public.wearable_external_activities (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  lap_index integer not null,
  start_at timestamptz,
  duration_seconds integer,
  distance_m numeric,
  avg_heart_rate integer,
  max_heart_rate integer,
  avg_pace_sec_per_km numeric,
  avg_cadence numeric,
  avg_power_w numeric,
  elevation_gain_m numeric,
  payload_meta jsonb not null default '{}'::jsonb,
  unique (activity_id, lap_index)
);

create index if not exists wearable_activity_laps_activity_idx on public.wearable_activity_laps (activity_id);

alter table public.wearable_activity_laps enable row level security;
alter table public.wearable_activity_laps force row level security;
revoke all on table public.wearable_activity_laps from anon, public;
grant select, insert, update, delete on table public.wearable_activity_laps to authenticated, service_role;

create policy wearable_activity_laps_select on public.wearable_activity_laps
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy wearable_activity_laps_mutate on public.wearable_activity_laps
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Time-series samples (retain carefully; prefer daily aggregates for dashboards)
create table if not exists public.wearable_metric_samples (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  provider text not null,
  metric_slug text not null,
  observed_at timestamptz not null,
  value numeric not null,
  unit text not null,
  device_uid text,
  quality text not null default 'unknown',
  source_stream text,
  unique (user_id, provider, metric_slug, observed_at, source_stream)
);

create index if not exists wearable_metric_samples_lookup_idx
  on public.wearable_metric_samples (user_id, metric_slug, observed_at desc);

alter table public.wearable_metric_samples enable row level security;
alter table public.wearable_metric_samples force row level security;
revoke all on table public.wearable_metric_samples from anon, public;
grant select, insert, update, delete on table public.wearable_metric_samples to authenticated, service_role;

create policy wearable_metric_samples_select on public.wearable_metric_samples
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy wearable_metric_samples_mutate on public.wearable_metric_samples
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- Athlete baselines, training load, readiness assessments, workout exports
-- ---------------------------------------------------------------------------
create table if not exists public.athlete_baselines (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  metric_slug text not null,
  window_days integer not null check (window_days in (7, 14, 28, 90)),
  mean_value numeric,
  median_value numeric,
  stddev_value numeric,
  min_value numeric,
  max_value numeric,
  sample_count integer not null default 0,
  confidence text not null default 'insufficient'
    check (confidence in ('insufficient', 'low', 'medium', 'high')),
  computed_at timestamptz not null default now(),
  as_of_day date not null,
  unique (user_id, metric_slug, window_days, as_of_day)
);

create index if not exists athlete_baselines_user_metric_idx
  on public.athlete_baselines (user_id, metric_slug, as_of_day desc);

alter table public.athlete_baselines enable row level security;
alter table public.athlete_baselines force row level security;
revoke all on table public.athlete_baselines from anon, public;
grant select, insert, update, delete on table public.athlete_baselines to authenticated, service_role;

create policy athlete_baselines_select on public.athlete_baselines
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy athlete_baselines_mutate on public.athlete_baselines
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table if not exists public.training_load_daily (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  load_day date not null,
  cardiovascular_load numeric not null default 0,
  metabolic_load numeric not null default 0,
  muscular_load numeric not null default 0,
  mechanical_impact numeric not null default 0,
  neuromuscular_load numeric not null default 0,
  duration_seconds integer not null default 0,
  session_count integer not null default 0,
  sport_breakdown jsonb not null default '{}'::jsonb,
  muscle_group_breakdown jsonb not null default '{}'::jsonb,
  acute_load numeric,
  chronic_load numeric,
  method_version text not null default 'v1',
  sources text[] not null default '{}',
  computed_at timestamptz not null default now(),
  unique (user_id, load_day, method_version)
);

create index if not exists training_load_daily_user_day_idx
  on public.training_load_daily (user_id, load_day desc);

alter table public.training_load_daily enable row level security;
alter table public.training_load_daily force row level security;
revoke all on table public.training_load_daily from anon, public;
grant select, insert, update, delete on table public.training_load_daily to authenticated, service_role;

create policy training_load_daily_select on public.training_load_daily
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy training_load_daily_mutate on public.training_load_daily
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table if not exists public.readiness_assessments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  scored_on date not null,
  score numeric check (score is null or score between 0 and 100),
  category text,
  confidence text not null default 'insufficient'
    check (confidence in ('insufficient', 'low', 'medium', 'high')),
  train_recommendation text not null default 'train_as_planned',
  positive_factors jsonb not null default '[]'::jsonb,
  negative_factors jsonb not null default '[]'::jsonb,
  contributing_metrics jsonb not null default '[]'::jsonb,
  source_mix jsonb not null default '{}'::jsonb,
  calculation_version text not null default 'tamreen_v1',
  explanation text not null default '',
  readiness_score_id uuid references public.readiness_scores (id) on delete set null,
  computed_at timestamptz not null default now(),
  unique (user_id, scored_on, calculation_version)
);

create index if not exists readiness_assessments_user_day_idx
  on public.readiness_assessments (user_id, scored_on desc);

alter table public.readiness_assessments enable row level security;
alter table public.readiness_assessments force row level security;
revoke all on table public.readiness_assessments from anon, public;
grant select, insert, update, delete on table public.readiness_assessments to authenticated, service_role;

create policy readiness_assessments_select on public.readiness_assessments
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy readiness_assessments_mutate on public.readiness_assessments
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table if not exists public.workout_exports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  workout_id uuid not null references public.workouts (id) on delete cascade,
  provider text not null,
  status text not null default 'not_exported'
    check (status in (
      'not_exported', 'publishing', 'published', 'awaiting_device',
      'confirmed_on_device', 'failed', 'updated', 'cancelled'
    )),
  external_workout_id text,
  workout_version integer not null default 1,
  last_error text,
  provider_response_meta jsonb not null default '{}'::jsonb,
  published_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (user_id, workout_id, provider)
);

create index if not exists workout_exports_user_status_idx
  on public.workout_exports (user_id, status);

alter table public.workout_exports enable row level security;
alter table public.workout_exports force row level security;
revoke all on table public.workout_exports from anon, public;
grant select, insert, update, delete on table public.workout_exports to authenticated, service_role;

create policy workout_exports_select on public.workout_exports
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy workout_exports_mutate on public.workout_exports
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create trigger workout_exports_updated
  before update on public.workout_exports
  for each row execute function private.set_updated_at();

-- Plan adaptation history (auditable); complements training_adaptations / ai_recommendations
create table if not exists public.plan_adaptation_history (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  workout_id uuid references public.workouts (id) on delete set null,
  recommendation_id uuid references public.ai_recommendations (id) on delete set null,
  original_snapshot jsonb not null default '{}'::jsonb,
  proposed_snapshot jsonb not null default '{}'::jsonb,
  accepted_snapshot jsonb,
  decision text not null default 'pending'
    check (decision in ('pending', 'accepted', 'kept_original', 'modified', 'auto_accepted', 'superseded')),
  reason text not null default '',
  triggering_metrics jsonb not null default '[]'::jsonb,
  confidence text,
  expected_effect text,
  cooldown_until timestamptz,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create index if not exists plan_adaptation_history_user_idx
  on public.plan_adaptation_history (user_id, created_at desc);

alter table public.plan_adaptation_history enable row level security;
alter table public.plan_adaptation_history force row level security;
revoke all on table public.plan_adaptation_history from anon, public;
grant select, insert, update, delete on table public.plan_adaptation_history to authenticated, service_role;

create policy plan_adaptation_history_select on public.plan_adaptation_history
  for select to authenticated using ((select private.can_read_athlete(user_id)));
create policy plan_adaptation_history_mutate on public.plan_adaptation_history
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Metric definition extensions for Garmin catalogue (additive)
insert into public.health_metric_definitions
  (slug, category, display_name, default_unit, value_type, min_value, max_value, frequency_hint, description)
values
  ('body_battery', 'recovery', 'Body Battery', 'score', 'score', 0, 100, 'daily', 'Garmin Body Battery when provided by the device.'),
  ('training_readiness_garmin', 'recovery', 'Garmin Training Readiness', 'score', 'score', 0, 100, 'daily', 'Garmin proprietary training readiness when available.'),
  ('hrv_status', 'cardiovascular', 'HRV status', 'text', 'text', null, null, 'daily', 'Garmin HRV status label when available.'),
  ('overnight_hrv', 'cardiovascular', 'Overnight HRV', 'ms', 'number', 1, 300, 'daily', 'Overnight HRV from wearable sleep summary.'),
  ('stress_avg', 'recovery', 'Average stress', 'score', 'score', 0, 100, 'daily', 'Average daily stress score from wearable.'),
  ('vo2_max_running', 'aerobic', 'Running VO₂ max', 'ml/kg/min', 'number', 10, 90, 'occasional', 'Running VO₂ max estimate from wearable.'),
  ('vo2_max_cycling', 'aerobic', 'Cycling VO₂ max', 'ml/kg/min', 'number', 10, 90, 'occasional', 'Cycling VO₂ max estimate from wearable.'),
  ('fitness_age', 'aerobic', 'Fitness age', 'years', 'integer', 10, 100, 'occasional', 'Wearable fitness age estimate.'),
  ('lactate_threshold_hr', 'aerobic', 'Lactate threshold HR', 'bpm', 'integer', 80, 230, 'occasional', 'Lactate threshold heart rate.'),
  ('training_load', 'load', 'Training load', 'score', 'number', 0, 10000, 'daily', 'Provider or Tamreen training load.'),
  ('acute_training_load', 'load', 'Acute training load', 'score', 'number', 0, 10000, 'daily', 'Short-term training load.'),
  ('chronic_training_load', 'load', 'Chronic training load', 'score', 'number', 0, 10000, 'daily', 'Longer-term training load.'),
  ('respiration_rate', 'cardiovascular', 'Respiration rate', 'brpm', 'number', 4, 60, 'daily', 'Breaths per minute.'),
  ('spo2', 'cardiovascular', 'Blood oxygen', '%', 'number', 50, 100, 'daily', 'SpO₂ percentage.'),
  ('floors_climbed', 'lifestyle', 'Floors climbed', 'floors', 'number', 0, 500, 'daily', 'Floors climbed.'),
  ('intensity_minutes', 'lifestyle', 'Intensity minutes', 'min', 'integer', 0, 1440, 'daily', 'Moderate-to-vigorous intensity minutes.'),
  ('active_calories', 'lifestyle', 'Active calories', 'kcal', 'number', 0, 20000, 'daily', 'Active energy expenditure estimate.'),
  ('bone_mass_kg', 'body', 'Bone mass', 'kg', 'number', 0, 20, 'occasional', 'Bone mass from compatible scale.'),
  ('body_water_pct', 'body', 'Body water', '%', 'number', 20, 80, 'occasional', 'Body water percentage.'),
  ('skeletal_muscle_mass_kg', 'body', 'Skeletal muscle mass', 'kg', 'number', 5, 100, 'occasional', 'Skeletal muscle mass.')
on conflict (slug) do nothing;
