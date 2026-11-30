-- GRIND — calorie and protein tracking (phase 1): profile inputs, meals, meal items, meal photos,
-- and a daily limit for AI meal scans.
-- Agent (OAuth) tokens are user JWTs carrying a `client_id` claim (see 021/023); they may read and
-- write meals as text through RLS, but never touch meal photos.
-- Idempotent: safe to run more than once.

-- ── 1. profiles: what the targets are built from ──────────────────────────────
alter table public.profiles add column if not exists height_cm numeric;
alter table public.profiles add column if not exists nutrition_goal text;
alter table public.profiles add column if not exists goal_rate_kg numeric;
alter table public.profiles add column if not exists activity_level text;
alter table public.profiles add column if not exists protein_per_kg numeric;
alter table public.profiles add column if not exists target_mode text default 'auto';
alter table public.profiles add column if not exists custom_kcal int;
alter table public.profiles add column if not exists custom_protein_g int;
alter table public.profiles add column if not exists custom_carbs_g int;
alter table public.profiles add column if not exists custom_fat_g int;
alter table public.profiles add column if not exists burn_bonus_enabled boolean not null default true;

alter table public.profiles drop constraint if exists profiles_height_cm_check;
alter table public.profiles add constraint profiles_height_cm_check
  check (height_cm is null or height_cm between 100 and 250);
alter table public.profiles drop constraint if exists profiles_nutrition_goal_check;
alter table public.profiles add constraint profiles_nutrition_goal_check
  check (nutrition_goal is null or nutrition_goal in ('lose', 'maintain', 'gain'));
alter table public.profiles drop constraint if exists profiles_goal_rate_kg_check;
alter table public.profiles add constraint profiles_goal_rate_kg_check
  check (goal_rate_kg is null or goal_rate_kg between 0 and 1);
alter table public.profiles drop constraint if exists profiles_activity_level_check;
alter table public.profiles add constraint profiles_activity_level_check
  check (activity_level is null or activity_level in ('sedentary', 'light', 'moderate', 'active', 'very_active'));
alter table public.profiles drop constraint if exists profiles_protein_per_kg_check;
alter table public.profiles add constraint profiles_protein_per_kg_check
  check (protein_per_kg is null or protein_per_kg between 1.0 and 3.0);
alter table public.profiles drop constraint if exists profiles_target_mode_check;
alter table public.profiles add constraint profiles_target_mode_check
  check (target_mode is null or target_mode in ('auto', 'custom'));
alter table public.profiles drop constraint if exists profiles_custom_kcal_check;
alter table public.profiles add constraint profiles_custom_kcal_check
  check (custom_kcal is null or custom_kcal between 800 and 6000);
alter table public.profiles drop constraint if exists profiles_custom_protein_g_check;
alter table public.profiles add constraint profiles_custom_protein_g_check
  check (custom_protein_g is null or custom_protein_g between 0 and 500);
alter table public.profiles drop constraint if exists profiles_custom_carbs_g_check;
alter table public.profiles add constraint profiles_custom_carbs_g_check
  check (custom_carbs_g is null or custom_carbs_g between 0 and 1000);
alter table public.profiles drop constraint if exists profiles_custom_fat_g_check;
alter table public.profiles add constraint profiles_custom_fat_g_check
  check (custom_fat_g is null or custom_fat_g between 0 and 400);

-- ── 2. meals ──────────────────────────────────────────────────────────────────
create table if not exists public.meals (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  eaten_on   date not null,
  slot       text not null check (slot in ('breakfast', 'lunch', 'dinner', 'snack')),
  source     text not null check (source in ('photo', 'quick', 'agent')),
  note       text check (note is null or char_length(note) <= 300),
  photo_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists meals_user_eaten_on_idx on public.meals (user_id, eaten_on desc);

alter table public.meals enable row level security;

drop policy if exists "meals_select_own" on public.meals;
create policy "meals_select_own" on public.meals for select using (auth.uid() = user_id);
drop policy if exists "meals_insert_own" on public.meals;
create policy "meals_insert_own" on public.meals for insert with check (auth.uid() = user_id);
drop policy if exists "meals_update_own" on public.meals;
create policy "meals_update_own" on public.meals for update
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
drop policy if exists "meals_delete_own" on public.meals;
-- An agent can't delete a meal that has a photo: it can't remove the file, which would stay stored for ever.
create policy "meals_delete_own" on public.meals for delete
  using (auth.uid() = user_id and (photo_path is null or (auth.jwt() ->> 'client_id') is null));

drop trigger if exists meals_set_updated_at on public.meals;
create trigger meals_set_updated_at
  before update on public.meals
  for each row execute function public.set_updated_at();

-- Agents can't attach meal photos in phase 1: photo_path stays null on insert and unchanged on update.
-- The app (no client_id claim) and the service role (no JWT) are unaffected.
create or replace function public.guard_agent_meal_photo()
returns trigger
language plpgsql
as $$
begin
  if (auth.jwt() ->> 'client_id') is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.photo_path is null then
      return new;
    end if;
  elsif new.photo_path is not distinct from old.photo_path then
    return new;
  end if;

  raise exception 'Agents can''t change meal photos' using errcode = '42501';
end;
$$;

drop trigger if exists guard_agent_meal_photo on public.meals;
create trigger guard_agent_meal_photo
  before insert or update on public.meals
  for each row execute function public.guard_agent_meal_photo();

-- ── 3. meal_items ─────────────────────────────────────────────────────────────
create table if not exists public.meal_items (
  id         uuid primary key default gen_random_uuid(),
  meal_id    uuid not null references public.meals (id) on delete cascade,
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 120),
  grams      numeric check (grams is null or grams between 0 and 5000),
  kcal       numeric not null check (kcal between 0 and 10000),
  protein_g  numeric not null default 0 check (protein_g between 0 and 1000),
  carbs_g    numeric not null default 0 check (carbs_g between 0 and 1000),
  fat_g      numeric not null default 0 check (fat_g between 0 and 1000),
  fiber_g    numeric check (fiber_g is null or fiber_g between 0 and 1000),
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists meal_items_meal_id_idx on public.meal_items (meal_id);

alter table public.meal_items enable row level security;

drop policy if exists "meal_items_select_own" on public.meal_items;
create policy "meal_items_select_own" on public.meal_items for select using (auth.uid() = user_id);

drop policy if exists "meal_items_insert_own" on public.meal_items;
create policy "meal_items_insert_own" on public.meal_items for insert
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.meals m where m.id = meal_id and m.user_id = auth.uid())
  );

drop policy if exists "meal_items_update_own" on public.meal_items;
create policy "meal_items_update_own" on public.meal_items for update
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.meals m where m.id = meal_id and m.user_id = auth.uid())
  );

drop policy if exists "meal_items_delete_own" on public.meal_items;
create policy "meal_items_delete_own" on public.meal_items for delete using (auth.uid() = user_id);

-- ── 4. Storage: meal-photos (private; app only, never agents) ─────────────────
-- Path convention: {user_id}/{meal_id}/{filename}
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('meal-photos', 'meal-photos', false, 1048576, array['image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "meal_photos_select_own" on storage.objects;
create policy "meal_photos_select_own"
  on storage.objects for select
  using (
    bucket_id = 'meal-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (auth.jwt() ->> 'client_id') is null
  );

drop policy if exists "meal_photos_insert_own" on storage.objects;
create policy "meal_photos_insert_own"
  on storage.objects for insert
  with check (
    bucket_id = 'meal-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (auth.jwt() ->> 'client_id') is null
  );

drop policy if exists "meal_photos_update_own" on storage.objects;
create policy "meal_photos_update_own"
  on storage.objects for update
  using (
    bucket_id = 'meal-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (auth.jwt() ->> 'client_id') is null
  );

drop policy if exists "meal_photos_delete_own" on storage.objects;
create policy "meal_photos_delete_own"
  on storage.objects for delete
  using (
    bucket_id = 'meal-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and (auth.jwt() ->> 'client_id') is null
  );

-- ── 5. mcp_take: unchanged from 023 (meal_scan has its own function below) ───
-- Re-created exactly as in migration 023, so the 'meal_scan' bucket is NOT available through it.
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

-- ── 6. Per-user Gemini keys, encrypted with Supabase Vault ───────────────────
-- Each user brings their own Gemini API key for meal photo scans. The key lives in vault.secrets
-- (named gemini_key_<uid>); this table only points at it. RLS on with NO policies: clients can
-- never read the table. Only the security-definer functions below, and service_role, touch it.
create extension if not exists supabase_vault with schema vault;

create table if not exists public.user_api_keys (
  user_id          uuid primary key references auth.users on delete cascade,
  gemini_secret_id uuid,
  gemini_last4     text,
  updated_at       timestamptz not null default now()
);

alter table public.user_api_keys enable row level security;
revoke all on public.user_api_keys from public, anon, authenticated;

-- Deleting the row (clear_gemini_key, or the cascade from deleting the account) removes the secret.
create or replace function public.user_api_keys_delete_secret()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.gemini_secret_id is not null then
    delete from vault.secrets where id = old.gemini_secret_id;
  end if;
  return old;
end;
$$;

revoke all on function public.user_api_keys_delete_secret() from public, anon, authenticated;

drop trigger if exists user_api_keys_delete_secret on public.user_api_keys;
create trigger user_api_keys_delete_secret
  after delete on public.user_api_keys
  for each row execute function public.user_api_keys_delete_secret();

-- Agent tokens carry a client_id claim; they can never set, clear or read key status.
create or replace function public.set_gemini_key(p_key text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_key    text := btrim(coalesce(p_key, ''));
  v_name   text;
  v_secret uuid;
begin
  if v_uid is null or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if char_length(v_key) not between 30 and 80 or v_key !~ '^[A-Za-z0-9_\-]+$' or left(v_key, 4) <> 'AIza' then
    raise exception 'invalid key format' using errcode = '22023';
  end if;

  v_name := 'gemini_key_' || v_uid::text;
  perform pg_advisory_xact_lock(hashtext(v_name));

  select k.gemini_secret_id into v_secret from public.user_api_keys k where k.user_id = v_uid;
  if v_secret is not null and not exists (select 1 from vault.secrets s where s.id = v_secret) then
    v_secret := null;
  end if;
  if v_secret is null then
    -- A stray secret with our name (e.g. from an interrupted earlier call) would block create_secret
    delete from vault.secrets where name = v_name;
    v_secret := vault.create_secret(v_key, v_name, 'Gemini API key for meal photo scans');
  else
    perform vault.update_secret(v_secret, v_key, v_name, 'Gemini API key for meal photo scans');
  end if;

  insert into public.user_api_keys as k (user_id, gemini_secret_id, gemini_last4, updated_at)
  values (v_uid, v_secret, right(v_key, 4), now())
  on conflict (user_id) do update
    set gemini_secret_id = excluded.gemini_secret_id,
        gemini_last4     = excluded.gemini_last4,
        updated_at       = now();
end;
$$;

create or replace function public.clear_gemini_key()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  -- The after-delete trigger removes the vault secret
  delete from public.user_api_keys where user_id = v_uid;
  delete from vault.secrets where name = 'gemini_key_' || v_uid::text;
end;
$$;

-- The caller's own status only. Never the key.
create or replace function public.gemini_key_status()
returns table (has_key boolean, last4 text, updated_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or (auth.jwt() ->> 'client_id') is not null then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return query
    select (k.gemini_secret_id is not null), k.gemini_last4, k.updated_at
    from public.user_api_keys k
    where k.user_id = auth.uid();
  if not found then
    return query select false, null::text, null::timestamptz;
  end if;
end;
$$;

-- Decrypted key for the meal-scan Edge Function. service_role only.
create or replace function public.get_gemini_key_for(p_user uuid)
returns text
language sql
security definer
set search_path = ''
stable
as $$
  select ds.decrypted_secret
  from public.user_api_keys k
  join vault.decrypted_secrets ds on ds.id = k.gemini_secret_id
  where k.user_id = p_user;
$$;

revoke all on function public.set_gemini_key(text) from public, anon;
grant execute on function public.set_gemini_key(text) to authenticated;
revoke all on function public.clear_gemini_key() from public, anon;
grant execute on function public.clear_gemini_key() to authenticated;
revoke all on function public.gemini_key_status() from public, anon;
grant execute on function public.gemini_key_status() to authenticated;
revoke all on function public.get_gemini_key_for(uuid) from public, anon, authenticated;
grant execute on function public.get_gemini_key_for(uuid) to service_role;

-- ── 7. AI meal scans: 50 per user per fixed 24 h window ────────────────────────────
-- Scans use the user's own Gemini key, so there is no shared quota to protect. This only stops
-- runaway clients. The window is fixed: it starts at the first call and resets 24 h later. Key checks ("verify") share the same counter.
-- Returns 'ok', 'user_limit' or 'agent' (agent tokens never scan).
create or replace function public.meal_scan_take()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid   uuid := auth.uid();
  v_count int;
  v_win   constant int := 86400;
begin
  if v_uid is null or (auth.jwt() ->> 'client_id') is not null then
    return 'agent';
  end if;

  insert into public.mcp_rate_limits as r (user_id, bucket, window_start, count)
  values (v_uid, 'meal_scan', pg_catalog.now(), 1)
  on conflict on constraint mcp_rate_limits_pkey do update
    set window_start = case
          when r.window_start + pg_catalog.make_interval(secs => v_win) <= pg_catalog.now() then pg_catalog.now()
          else r.window_start
        end,
        count = case
          when r.window_start + pg_catalog.make_interval(secs => v_win) <= pg_catalog.now() then 1
          else r.count + 1
        end
  returning r.count into v_count;

  if v_count > 50 then
    return 'user_limit';
  end if;
  return 'ok';
end;
$$;

revoke all on function public.meal_scan_take() from public, anon;
grant execute on function public.meal_scan_take() to authenticated;
