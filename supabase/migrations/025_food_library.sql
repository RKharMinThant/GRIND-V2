-- GRIND — food library: food search sources, saved foods, copy meals.
-- Agent (OAuth) tokens are user JWTs carrying a `client_id` claim (see 021/023/024).
-- Idempotent: safe to run more than once.

-- ── 1. meals.source: more ways a meal can be created ─────────────────────────
do $$
declare
  c record;
begin
  for c in
    select conname
    from pg_constraint
    where conrelid = 'public.meals'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%source%'
  loop
    execute format('alter table public.meals drop constraint %I', c.conname);
  end loop;
end;
$$;

alter table public.meals add constraint meals_source_check
  check (source in ('photo', 'quick', 'agent', 'search', 'barcode', 'saved', 'copy'));

-- ── 2. saved_foods: the user's own food library (all nutrients are PER SERVING) ─
create table if not exists public.saved_foods (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 120),
  brand        text check (brand is null or char_length(brand) <= 80),
  origin       text not null check (origin in ('custom', 'usda', 'off')),
  origin_ref   text check (origin_ref is null or char_length(origin_ref) <= 64),
  serving_label text not null default '1 serving' check (char_length(serving_label) <= 40),
  serving_g    numeric check (serving_g is null or (serving_g > 0 and serving_g <= 5000)),
  kcal         numeric not null check (kcal between 0 and 10000),
  protein_g    numeric not null default 0 check (protein_g between 0 and 1000),
  carbs_g      numeric not null default 0 check (carbs_g between 0 and 1000),
  fat_g        numeric not null default 0 check (fat_g between 0 and 1000),
  fiber_g      numeric check (fiber_g is null or fiber_g between 0 and 1000),
  pinned       boolean not null default false,
  last_used_at timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create unique index if not exists saved_foods_user_origin_ref_key
  on public.saved_foods (user_id, origin, origin_ref) where origin_ref is not null;
create index if not exists saved_foods_user_pinned_used_idx
  on public.saved_foods (user_id, pinned, last_used_at desc);

alter table public.saved_foods enable row level security;

drop policy if exists "saved_foods_select_own" on public.saved_foods;
create policy "saved_foods_select_own" on public.saved_foods for select using (auth.uid() = user_id);
drop policy if exists "saved_foods_insert_own" on public.saved_foods;
create policy "saved_foods_insert_own" on public.saved_foods for insert with check (auth.uid() = user_id);
drop policy if exists "saved_foods_update_own" on public.saved_foods;
create policy "saved_foods_update_own" on public.saved_foods for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- Agents can read, add and edit saved foods but not delete them.
drop policy if exists "saved_foods_delete_own" on public.saved_foods;
create policy "saved_foods_delete_own" on public.saved_foods for delete
  using (auth.uid() = user_id and (auth.jwt() ->> 'client_id') is null);

drop trigger if exists saved_foods_set_updated_at on public.saved_foods;
create trigger saved_foods_set_updated_at
  before update on public.saved_foods
  for each row execute function public.set_updated_at();

-- At most 500 saved foods per user
create or replace function public.saved_foods_cap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.saved_foods f where f.user_id = new.user_id) >= 500 then
    raise exception 'Saved food limit reached (500)' using errcode = '54000';
  end if;
  return new;
end;
$$;

drop trigger if exists saved_foods_cap on public.saved_foods;
create trigger saved_foods_cap
  before insert on public.saved_foods
  for each row execute function public.saved_foods_cap();

-- ── 3. copy_meals: copy a day's meals (optionally one slot) to another day ────
create or replace function public.copy_meals(p_from date, p_to date, p_slot text default null)
returns int
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid     uuid := auth.uid();
  v_count   int;
  v_new_id  uuid;
  v_copied  int := 0;
  m         record;
begin
  if v_uid is null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_from is null or p_to is null then
    raise exception 'dates required' using errcode = '22023';
  end if;
  if p_from = p_to then
    raise exception 'from and to must differ' using errcode = '22023';
  end if;
  -- Server dates are UTC; a user at UTC+14 can already be two calendar days ahead of it
  if p_to > current_date + 2 then
    raise exception 'can''t copy to a date that far ahead' using errcode = '22023';
  end if;
  if p_slot is not null and p_slot not in ('breakfast', 'lunch', 'dinner', 'snack') then
    raise exception 'invalid slot' using errcode = '22023';
  end if;

  select count(*) into v_count
  from public.meals x
  where x.user_id = v_uid and x.eaten_on = p_from and (p_slot is null or x.slot = p_slot)
    and exists (select 1 from public.meal_items i where i.meal_id = x.id);
  if v_count > 20 then
    raise exception 'too many meals to copy' using errcode = '22023';
  end if;

  for m in
    select x.id, x.slot
    from public.meals x
    where x.user_id = v_uid and x.eaten_on = p_from and (p_slot is null or x.slot = p_slot)
      and exists (select 1 from public.meal_items i where i.meal_id = x.id)
    order by x.created_at, x.id
  loop
    insert into public.meals (user_id, eaten_on, slot, source, note, photo_path)
    values (v_uid, p_to, m.slot, 'copy', 'copied', null)
    returning id into v_new_id;

    insert into public.meal_items (meal_id, user_id, name, grams, kcal, protein_g, carbs_g, fat_g, fiber_g, sort_order)
    select v_new_id, v_uid, i.name, i.grams, i.kcal, i.protein_g, i.carbs_g, i.fat_g, i.fiber_g, i.sort_order
    from public.meal_items i
    where i.meal_id = m.id and i.user_id = v_uid
    order by i.sort_order, i.created_at, i.id;

    v_copied := v_copied + 1;
  end loop;

  return v_copied;
end;
$$;

revoke all on function public.copy_meals(date, date, text) from public, anon;
grant execute on function public.copy_meals(date, date, text) to authenticated;

-- ── 4. mcp_take: 024's buckets plus 'food_search' (120 per hour) and 'saved_food' (60 per hour) ──────────────
create or replace function public.mcp_take(bucket text, max_per_window int, window_seconds int)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid   uuid := auth.uid();
  v_max   int;
  v_win   int;
  v_count int;
begin
  if v_uid is null then
    return false;
  end if;

  case mcp_take.bucket
    when 'photo' then v_max := 20; v_win := 3600;
    when 'health' then v_max := 30; v_win := 600;
    when 'grind_age_refresh' then v_max := 2; v_win := 3600;
    when 'food_search' then v_max := 120; v_win := 3600;
    when 'saved_food' then v_max := 60; v_win := 3600;
    else return false;
  end case;

  insert into public.mcp_rate_limits as r (user_id, bucket, window_start, count)
  values (v_uid, mcp_take.bucket, now(), 1)
  on conflict on constraint mcp_rate_limits_pkey do update
    set window_start = case
          when r.window_start + make_interval(secs => v_win) <= now() then now()
          else r.window_start
        end,
        count = case
          when r.window_start + make_interval(secs => v_win) <= now() then 1
          else r.count + 1
        end
  returning r.count into v_count;

  return v_count <= v_max;
end;
$$;

revoke all on function public.mcp_take(text, int, int) from public, anon;
grant execute on function public.mcp_take(text, int, int) to authenticated;

notify pgrst, 'reload schema';
