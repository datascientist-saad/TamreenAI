-- Sport-specific frequency, experience, availability, logging prefs, and recovery estimates.
-- Backward compatible: existing rows keep prior scheduling behaviour until preferences are set.

-- ---------------------------------------------------------------------------
-- Athlete sport preferences (frequency + experience stay on athlete_sports)
-- ---------------------------------------------------------------------------

alter table public.athlete_sports
  add column if not exists target_sessions_per_week smallint
    check (target_sessions_per_week is null or target_sessions_per_week between 0 and 7),
  add column if not exists frequency_mode text not null default 'flexible'
    check (frequency_mode in ('fixed', 'flexible', 'adaptive')),
  add column if not exists preferred_days smallint[]
    check (preferred_days is null or preferred_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  add column if not exists strict_availability boolean not null default false,
  add column if not exists logging_detail text
    check (logging_detail is null or logging_detail in ('essential', 'standard', 'advanced')),
  add column if not exists gym_objective text
    check (gym_objective is null or gym_objective in (
      'strength', 'hypertrophy', 'athletic', 'power', 'endurance',
      'sport_specific', 'mobility', 'stability'
    ));

comment on column public.athlete_sports.target_sessions_per_week is
  'Requested weekly sessions for this sport. Null means let Tamreen decide (legacy / adaptive).';
comment on column public.athlete_sports.frequency_mode is
  'fixed = strongly prefer target; flexible = prefer but allow adjustment; adaptive = engine decides.';
comment on column public.athlete_sports.preferred_days is
  'Optional sport-specific preferred weekdays (0=Sun..6=Sat). Null inherits athlete_profiles.preferred_days.';
comment on column public.athlete_sports.logging_detail is
  'Remembered logging disclosure preference for this sport. Null derives from experience_level.';

-- Shared gym attendance when strength + bodybuilding are both selected.
alter table public.athlete_profiles
  add column if not exists gym_attendance_per_week smallint
    check (gym_attendance_per_week is null or gym_attendance_per_week between 0 and 7),
  add column if not exists max_session_minutes smallint
    check (max_session_minutes is null or max_session_minutes between 15 and 360),
  add column if not exists preferred_rest_days smallint[]
    check (preferred_rest_days is null or preferred_rest_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]);

comment on column public.athlete_profiles.gym_attendance_per_week is
  'Shared gym visit target when strength and/or bodybuilding are selected. Distinct from resistance stimulus frequency.';
comment on column public.athlete_profiles.max_session_minutes is
  'Optional per-session duration cap. Null falls back to minutes_per_day.';

-- ---------------------------------------------------------------------------
-- Workout execution state (in_progress for live tracking)
-- ---------------------------------------------------------------------------

alter table public.workouts
  drop constraint if exists workouts_status_check;

alter table public.workouts
  add constraint workouts_status_check
  check (status in ('planned', 'in_progress', 'completed', 'skipped', 'missed', 'moved'));

-- ---------------------------------------------------------------------------
-- Exercise classification extensions (versioned structured metadata)
-- ---------------------------------------------------------------------------

alter table public.exercise_library
  add column if not exists primary_muscles text[] not null default '{}',
  add column if not exists secondary_muscles text[] not null default '{}',
  add column if not exists mechanical_stress text
    check (mechanical_stress is null or mechanical_stress in ('low', 'moderate', 'high')),
  add column if not exists impact_level text
    check (impact_level is null or impact_level in ('none', 'low', 'moderate', 'high')),
  add column if not exists eccentric_loading text
    check (eccentric_loading is null or eccentric_loading in ('low', 'moderate', 'high')),
  add column if not exists cardio_demand text
    check (cardio_demand is null or cardio_demand in ('low', 'moderate', 'high')),
  add column if not exists systemic_fatigue text
    check (systemic_fatigue is null or systemic_fatigue in ('low', 'moderate', 'high')),
  add column if not exists classification_version smallint not null default 1;

-- Seed classifications for known library exercises (conservative, additive).
update public.exercise_library set
  primary_muscles = case
    when slug in ('back_squat', 'front_squat', 'goblet_squat', 'leg_press', 'lunges', 'bulgarian_split_squat') then array['quadriceps', 'glutes']
    when slug in ('romanian_deadlift', 'deadlift', 'hip_thrust', 'good_morning') then array['hamstrings', 'glutes', 'lower_back']
    when slug in ('bench_press', 'incline_press', 'push_up', 'dumbbell_press') then array['chest', 'front_deltoids', 'triceps']
    when slug in ('overhead_press', 'military_press', 'lateral_raise') then array['front_deltoids', 'side_deltoids']
    when slug in ('barbell_row', 'dumbbell_row', 'seated_row', 'pull_up', 'lat_pulldown') then array['upper_back', 'lats', 'biceps']
    when slug in ('face_pull', 'rear_delt_fly') then array['rear_deltoids', 'upper_back']
    when slug in ('bicep_curl', 'hammer_curl') then array['biceps']
    when slug in ('tricep_pushdown', 'skull_crusher', 'dip') then array['triceps']
    when slug in ('calf_raise') then array['calves']
    when slug in ('plank', 'dead_bug', 'ab_wheel') then array['abdominals']
    when slug in ('pallof_press', 'side_plank') then array['obliques', 'abdominals']
    when muscle_group = 'lower' then array['quadriceps', 'glutes']
    when muscle_group = 'upper' then array['chest', 'upper_back']
    when muscle_group = 'core' then array['abdominals']
    else array[]::text[]
  end,
  secondary_muscles = case
    when slug in ('back_squat', 'front_squat', 'goblet_squat') then array['hamstrings', 'core', 'adductors']
    when slug in ('romanian_deadlift', 'deadlift') then array['forearms_grip', 'upper_back']
    when slug in ('bench_press', 'incline_press') then array['side_deltoids']
    when slug in ('pull_up', 'lat_pulldown', 'barbell_row') then array['rear_deltoids', 'forearms_grip']
    when slug in ('overhead_press') then array['triceps', 'upper_back']
    else array[]::text[]
  end,
  mechanical_stress = case
    when slug in ('back_squat', 'deadlift', 'romanian_deadlift', 'front_squat') then 'high'
    when muscle_group = 'lower' then 'moderate'
    else 'low'
  end,
  impact_level = case when slug like '%jump%' or slug like '%plyo%' then 'high' else 'none' end,
  eccentric_loading = case
    when slug in ('romanian_deadlift', 'nordic_curl', 'good_morning') then 'high'
    when slug in ('back_squat', 'deadlift', 'lunges') then 'moderate'
    else 'low'
  end,
  cardio_demand = case when muscle_group = 'cardio' then 'high' else 'low' end,
  systemic_fatigue = case
    when slug in ('back_squat', 'deadlift', 'front_squat') then 'high'
    when muscle_group in ('lower', 'full') then 'moderate'
    else 'low'
  end
where classification_version = 1
  and coalesce(array_length(primary_muscles, 1), 0) = 0;

-- ---------------------------------------------------------------------------
-- Prescribed set targets: keep exercise_sets as the prescribed side of truth
-- ---------------------------------------------------------------------------

create unique index if not exists exercise_sets_unique_number
  on public.exercise_sets (workout_exercise_id, set_number);

-- ---------------------------------------------------------------------------
-- Multi-dimensional recovery estimates (explicitly estimated, not measured)
-- ---------------------------------------------------------------------------

create table if not exists public.recovery_estimates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  estimated_on date not null,
  muscular jsonb not null default '{}'::jsonb,
  cardiovascular numeric check (cardiovascular is null or cardiovascular between 0 and 100),
  mechanical numeric check (mechanical is null or mechanical between 0 and 100),
  systemic numeric check (systemic is null or systemic between 0 and 100),
  confidence numeric not null default 0.4 check (confidence between 0 and 1),
  methodology text not null default 'heuristic_v1',
  inputs jsonb not null default '{}'::jsonb,
  explanation text not null default '',
  created_at timestamptz not null default now(),
  unique (user_id, estimated_on, methodology)
);

alter table public.recovery_estimates enable row level security;

create policy recovery_estimates_rw on public.recovery_estimates for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists recovery_estimates_user_day_idx
  on public.recovery_estimates (user_id, estimated_on desc);

-- ---------------------------------------------------------------------------
-- Workout feedback body areas (optional soreness vs pain)
-- ---------------------------------------------------------------------------

alter table public.completed_workouts
  add column if not exists soreness_areas text[] not null default '{}',
  add column if not exists pain_areas text[] not null default '{}',
  add column if not exists feeling text
    check (feeling is null or feeling in ('exhausted', 'okay', 'good', 'great')),
  add column if not exists difficulty_label text
    check (difficulty_label is null or difficulty_label in ('easy', 'moderate', 'hard', 'very_hard')),
  add column if not exists wearable_activity_id uuid;

-- Link wearable activities without fabricating matches.
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'wearable_external_activities'
  ) then
    alter table public.completed_workouts
      drop constraint if exists completed_workouts_wearable_activity_id_fkey;
    alter table public.completed_workouts
      add constraint completed_workouts_wearable_activity_id_fkey
      foreign key (wearable_activity_id)
      references public.wearable_external_activities (id)
      on delete set null;
  end if;
end $$;

create unique index if not exists completed_workouts_one_per_planned
  on public.completed_workouts (workout_id)
  where workout_id is not null;

create unique index if not exists completed_workouts_one_per_wearable
  on public.completed_workouts (wearable_activity_id)
  where wearable_activity_id is not null;

-- ---------------------------------------------------------------------------
-- Training load records normalized across sports (unitless scores)
-- ---------------------------------------------------------------------------

create table if not exists public.session_load_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  workout_id uuid references public.workouts (id) on delete set null,
  completed_workout_id uuid references public.completed_workouts (id) on delete cascade,
  sport text not null,
  session_date date not null,
  muscular_load jsonb not null default '{}'::jsonb,
  cardiovascular_load numeric not null default 0,
  mechanical_load numeric not null default 0,
  systemic_load numeric not null default 0,
  source text not null default 'prescribed'
    check (source in ('prescribed', 'actual', 'wearable', 'estimated')),
  confidence numeric not null default 0.5 check (confidence between 0 and 1),
  created_at timestamptz not null default now()
);

alter table public.session_load_records enable row level security;

create policy session_load_records_rw on public.session_load_records for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create index if not exists session_load_records_user_day_idx
  on public.session_load_records (user_id, session_date desc);

grant select, insert, update, delete on public.recovery_estimates to authenticated;
grant select, insert, update, delete on public.session_load_records to authenticated;
