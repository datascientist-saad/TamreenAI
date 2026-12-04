-- Soft-delete updates fail when SELECT/ALL policies require deleted_at IS NULL:
-- Postgres also applies SELECT policies to the new row of an UPDATE with WHERE/RETURNING.
-- Mirror the workouts fix: owners can still see their own soft-deleted rows; apps filter live rows.

-- ---------------------------------------------------------------------------
-- events
-- ---------------------------------------------------------------------------
drop policy if exists events_owner_rw on public.events;

create policy events_owner_select on public.events
  for select to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and private.is_org_owner(organization_id))
    or private.is_coach_of(owner_user_id)
  );

create policy events_owner_insert on public.events
  for insert to authenticated
  with check (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and private.is_org_owner(organization_id))
  );

create policy events_owner_update on public.events
  for update to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and private.is_org_owner(organization_id))
    or private.is_coach_of(owner_user_id)
  )
  with check (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and private.is_org_owner(organization_id))
  );

create policy events_owner_delete on public.events
  for delete to authenticated
  using (
    owner_user_id = (select auth.uid())
    or (organization_id is not null and private.is_org_owner(organization_id))
  );

-- ---------------------------------------------------------------------------
-- health_measurements
-- ---------------------------------------------------------------------------
drop policy if exists health_measurements_rw on public.health_measurements;

create policy health_measurements_select on public.health_measurements
  for select to authenticated
  using (private.can_read_athlete(user_id));

create policy health_measurements_insert on public.health_measurements
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy health_measurements_update on public.health_measurements
  for update to authenticated
  using (private.can_read_athlete(user_id))
  with check (user_id = (select auth.uid()));

create policy health_measurements_delete on public.health_measurements
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- food_entries
-- ---------------------------------------------------------------------------
drop policy if exists food_entries_rw on public.food_entries;

create policy food_entries_select on public.food_entries
  for select to authenticated
  using (private.can_read_athlete(user_id));

create policy food_entries_insert on public.food_entries
  for insert to authenticated
  with check (user_id = (select auth.uid()));

create policy food_entries_update on public.food_entries
  for update to authenticated
  using (private.can_read_athlete(user_id))
  with check (user_id = (select auth.uid()));

create policy food_entries_delete on public.food_entries
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------------------
-- training_plans
-- ---------------------------------------------------------------------------
drop policy if exists plans_rw on public.training_plans;

create policy plans_select on public.training_plans
  for select to authenticated
  using (private.can_read_athlete(user_id));

create policy plans_insert on public.training_plans
  for insert to authenticated
  with check (user_id = (select auth.uid()) or private.is_coach_of(user_id));

create policy plans_update on public.training_plans
  for update to authenticated
  using (private.can_read_athlete(user_id))
  with check (user_id = (select auth.uid()) or private.is_coach_of(user_id));

create policy plans_delete on public.training_plans
  for delete to authenticated
  using (user_id = (select auth.uid()) or private.is_coach_of(user_id));
