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

-- Deletes the signed-in person's account; their pages go with it.
create or replace function public.delete_account() returns void
language sql security definer set search_path = '' as $$
  delete from auth.users where id = (select auth.uid());
$$;
revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;
