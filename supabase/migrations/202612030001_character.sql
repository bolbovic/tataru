-- A single revision covers the settings, progression and completions used to make
-- one plan. Completing a quest and applying its reputation gain commit together.
create table public.characters (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  state jsonb not null check (jsonb_typeof(state) = 'object'),
  profile jsonb check (jsonb_typeof(profile) = 'object'),
  version bigint not null default 1
);

alter table public.characters enable row level security;
revoke all on public.characters from public, anon, authenticated;
grant select on public.characters to authenticated;
grant insert (state), update (state, profile) on public.characters to authenticated;

create policy owner_reads on public.characters for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy owner_creates on public.characters for insert to authenticated
  with check ((select auth.uid()) = owner_id);
create policy owner_updates on public.characters for update to authenticated
  using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);

create function public.advance_character_revision() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.version := old.version + 1;
  return new;
end;
$$;
create trigger character_revision before update on public.characters
for each row execute function public.advance_character_revision();
