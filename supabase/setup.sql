-- Wordle duel: paste all of this into the Supabase SQL editor and press Run.
-- Safe to run again: it never deletes scores or changes the passcode.
--
-- There is no passcode to begin with, so anyone who finds the page can change scores.
-- To require one:   select duel_private.set_passcode('four words you all know');
-- To remove it:     select duel_private.set_passcode(null);

create extension if not exists pgcrypto with schema extensions;
create schema if not exists duel_private;
revoke all on schema duel_private from public;

create table if not exists duel_private.docs (
  part text not null check (part in ('results', 'players', 'words')),
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (part, id)
);
create table if not exists duel_private.meta (
  only_row boolean primary key default true check (only_row),
  rev bigint not null default 0,
  pass_hash text
);
insert into duel_private.meta default values on conflict do nothing;
alter table duel_private.docs enable row level security;
alter table duel_private.meta enable row level security;

create or replace function duel_private.set_passcode(pass text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if length(pass) < 10 then raise exception 'Use at least 10 characters'; end if;
  update duel_private.meta set pass_hash = case when pass is null then null else extensions.crypt(pass, extensions.gen_salt('bf', 8)) end where only_row;
  return case when pass is null then 'Passcode removed' else 'Passcode set' end;
end $$;

create or replace function duel_private.check_pass(pass text) returns void
language plpgsql security definer set search_path = '' as $$
declare h text;
begin
  select pass_hash into h from duel_private.meta;
  if h is not null and extensions.crypt(coalesce(pass, ''), h) <> h then
    raise exception 'passcode' using errcode = 'P0001';
  end if;
end $$;

-- The page can reach the scores only through the three functions below.
create or replace function public.duel_load(pass text default null, since bigint default -1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r bigint;
begin
  perform duel_private.check_pass(pass);
  select rev into r from duel_private.meta;
  if r = since then return jsonb_build_object('rev', r); end if;
  return jsonb_build_object('rev', r, 'docs',
    (select coalesce(jsonb_agg(jsonb_build_array(part, id, data)), '[]'::jsonb) from duel_private.docs));
end $$;

create or replace function public.duel_put(part text, id text, data jsonb, pass text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare ok boolean;
begin
  perform duel_private.check_pass(pass);
  ok := case part when 'results' then id ~ '^[0-9]{1,5}-[a-h]$' when 'players' then id ~ '^[a-h]$' when 'words' then id ~ '^[0-9]{1,5}$' else false end;
  if ok is not true or jsonb_typeof(data) is distinct from 'object' or length(data::text) > 2000 then
    raise exception 'invalid' using errcode = 'P0001';
  end if;
  -- Taking the meta row first makes writers queue, so the revision always matches the scores.
  update duel_private.meta set rev = rev + 1 where only_row;
  if (select count(*) from duel_private.docs) >= 50000 then raise exception 'full' using errcode = 'P0001'; end if;
  insert into duel_private.docs as d (part, id, data) values (duel_put.part, duel_put.id, duel_put.data)
    on conflict on constraint docs_pkey do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.duel_delete(part text, id text, pass text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform duel_private.check_pass(pass);
  update duel_private.meta set rev = rev + 1 where only_row;
  delete from duel_private.docs d where d.part = duel_delete.part and d.id = duel_delete.id;
end $$;

revoke all on all functions in schema duel_private from public;
revoke all on function public.duel_load(text, bigint), public.duel_put(text, text, jsonb, text), public.duel_delete(text, text, text) from public;
grant execute on function public.duel_load(text, bigint), public.duel_put(text, text, jsonb, text), public.duel_delete(text, text, text) to anon, authenticated;
notify pgrst, 'reload schema';
select 'Wordle duel is ready' as result;
