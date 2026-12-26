-- Clackety's database. Paste all of it into Supabase's SQL Editor and run it.
-- It's safe to run again.

create table if not exists public.pages (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day date not null,
  text text not null default '',
  notes jsonb not null default '[]',
  finished_at bigint not null default 0,
  deleted boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (user_id, day),
  constraint text_size check (length(text) <= 500000),
  constraint notes_shape check (jsonb_typeof(notes) = 'array' and length(notes::text) <= 500000),
  -- A page that was thrown away leaves a marker so other devices drop it too,
  -- but never its contents.
  constraint deleted_is_empty check (not deleted or (text = '' and notes = '[]'))
);

create index if not exists pages_changes on public.pages (user_id, updated_at);

create or replace function public.touch_page() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists touch_page on public.pages;
create trigger touch_page before insert or update on public.pages
for each row execute function public.touch_page();

-- Signed-in people can reach their own pages. Nobody else can reach any.
alter table public.pages enable row level security;
revoke all on public.pages from anon, authenticated;
grant select, insert, update on public.pages to authenticated;

drop policy if exists "read own pages" on public.pages;
create policy "read own pages" on public.pages for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "add own pages" on public.pages;
create policy "add own pages" on public.pages for insert to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "change own pages" on public.pages;
create policy "change own pages" on public.pages for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- "Lock my journal". A locked page is kept in `sealed`, encrypted on the
-- writer's device, and its other columns are empty. `locks` holds the journal's
-- key, itself encrypted with a password, and maybe a spare key, that we never
-- receive.
alter table public.pages add column if not exists sealed text;
alter table public.pages drop constraint if exists sealed_shape;
alter table public.pages add constraint sealed_shape check (
  sealed is null
  or (length(sealed) <= 5000000 and text = '' and notes = '[]' and finished_at = 0 and not deleted)
);

create table if not exists public.locks (
  user_id uuid primary key references auth.users (id) on delete cascade,
  id uuid not null,
  iterations integer not null check (iterations between 100000 and 10000000),
  password_salt text not null check (length(password_salt) <= 200),
  password_key text not null check (length(password_key) <= 200),
  recovery_salt text check (length(recovery_salt) <= 200),
  recovery_key text check (length(recovery_key) <= 200),
  created_at timestamptz not null default now()
);

alter table public.locks alter column recovery_salt drop not null;
alter table public.locks alter column recovery_key drop not null;

alter table public.locks enable row level security;
revoke all on public.locks from anon, authenticated;
grant select on public.locks to authenticated;
grant update (password_salt, password_key, recovery_salt, recovery_key) on public.locks to authenticated;

drop policy if exists "read own lock" on public.locks;
create policy "read own lock" on public.locks for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "change own password" on public.locks;
create policy "change own password" on public.locks for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- A locked journal takes only pages sealed with its own key, so a device that
-- hasn't heard about the lock can't save readable ones.
create or replace function public.check_seal() returns trigger
language plpgsql set search_path = '' as $$
declare
  key_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 0));
  select id into key_id from public.locks where user_id = new.user_id;
  if new.deleted then return new; end if;
  if key_id is null and new.sealed is not null then
    raise exception 'This journal is not locked';
  end if;
  if key_id is not null and (new.sealed is null or split_part(new.sealed, '.', 1) <> key_id::text) then
    raise exception 'This journal is locked';
  end if;
  return new;
end $$;

drop trigger if exists check_seal on public.pages;
create trigger check_seal before insert or update on public.pages
for each row execute function public.check_seal();

-- Locking and unlocking replace every page at once, or change nothing at all.
-- Each page says which version it was made from, so newer ones aren't lost.
create or replace function public.lock_journal(new_lock jsonb, sealed_pages jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Not signed in'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(me::text, 0));
  insert into public.locks (user_id, id, iterations, password_salt, password_key, recovery_salt, recovery_key)
  values (me, (new_lock ->> 'id')::uuid, (new_lock ->> 'iterations')::integer,
    new_lock ->> 'password_salt', new_lock ->> 'password_key',
    new_lock ->> 'recovery_salt', new_lock ->> 'recovery_key');
  update public.pages p set text = '', notes = '[]', finished_at = 0, sealed = s.sealed
  from pg_catalog.jsonb_to_recordset(sealed_pages) as s (day date, updated_at timestamptz, sealed text)
  where p.user_id = me and p.day = s.day and p.updated_at = s.updated_at and not p.deleted;
  if exists (select 1 from public.pages where user_id = me and not deleted and sealed is null) then
    raise exception 'The pages have changed, try again';
  end if;
end $$;

create or replace function public.unlock_journal(open_pages jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'Not signed in'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(me::text, 0));
  delete from public.locks where user_id = me;
  update public.pages p set text = o.text, notes = o.notes, finished_at = o.finished_at, sealed = null
  from pg_catalog.jsonb_to_recordset(open_pages) as o (day date, updated_at timestamptz, text text, notes jsonb, finished_at bigint)
  where p.user_id = me and p.day = o.day and p.updated_at = o.updated_at and not p.deleted;
  if exists (select 1 from public.pages where user_id = me and sealed is not null) then
    raise exception 'The pages have changed, try again';
  end if;
end $$;

revoke all on function public.lock_journal(jsonb, jsonb) from public, anon;
revoke all on function public.unlock_journal(jsonb) from public, anon;
grant execute on function public.lock_journal(jsonb, jsonb) to authenticated;
grant execute on function public.unlock_journal(jsonb) to authenticated;

-- Deletes the signed-in person's account; their pages go with it.
create or replace function public.delete_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

notify pgrst, 'reload schema';
