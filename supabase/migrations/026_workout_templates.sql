-- Workout templates: named groups of tracked lifts with target sets and reps, used by the live
-- session ("Start push day") and the one-screen quick log. Templates are either learned from the
-- user's history (source 'auto', suggested by the app) or made / edited by the user ('user').
-- items: [{ "lift_id": uuid, "sets": int, "reps": int }] in display order.

create table if not exists public.workout_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  workout_type text,
  focus_areas text,
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 30),
  source text not null default 'user' check (source in ('user', 'auto')),
  position integer not null default 0,
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists workout_templates_user_idx
  on public.workout_templates (user_id, position);

alter table public.workout_templates enable row level security;

drop policy if exists "workout_templates_select_own" on public.workout_templates;
create policy "workout_templates_select_own" on public.workout_templates for select
  using (auth.uid() = user_id);

drop policy if exists "workout_templates_insert_own" on public.workout_templates;
create policy "workout_templates_insert_own" on public.workout_templates for insert
  with check (auth.uid() = user_id);

drop policy if exists "workout_templates_update_own" on public.workout_templates;
create policy "workout_templates_update_own" on public.workout_templates for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Agents can read, add and edit templates but not delete them.
drop policy if exists "workout_templates_delete_own" on public.workout_templates;
create policy "workout_templates_delete_own" on public.workout_templates for delete
  using (auth.uid() = user_id and (auth.jwt() ->> 'client_id') is null);

drop trigger if exists workout_templates_set_updated_at on public.workout_templates;
create trigger workout_templates_set_updated_at
  before update on public.workout_templates
  for each row execute function public.set_updated_at();

-- At most 50 templates per user
create or replace function public.workout_templates_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- An upsert that edits an existing row arrives as an insert: it must not count against the cap
  if exists (select 1 from public.workout_templates t where t.id = new.id) then
    return new;
  end if;
  if (select count(*) from public.workout_templates t where t.user_id = new.user_id) >= 50 then
    raise exception 'Template limit reached (50)' using errcode = '54000';
  end if;
  return new;
end;
$$;

drop trigger if exists workout_templates_cap on public.workout_templates;
create trigger workout_templates_cap
  before insert on public.workout_templates
  for each row execute function public.workout_templates_cap();

notify pgrst, 'reload schema';
