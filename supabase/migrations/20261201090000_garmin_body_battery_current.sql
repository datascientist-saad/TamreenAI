-- Store Garmin Body Battery "current / most recent" separately from daily high/low.
-- Garmin Connect shows the latest value; max alone is not the card value athletes compare.

alter table public.wearable_daily_summaries
  add column if not exists body_battery_current integer;

comment on column public.wearable_daily_summaries.body_battery_current is
  'Most recent Body Battery reading for the summary day (what Garmin Connect typically shows).';
