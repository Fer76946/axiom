begin;

-- Independent gradebooks: no links, triggers, or writes to existing grade tables.
create table public.gradebooks (
  id uuid primary key,
  data jsonb not null check (jsonb_typeof(data) = 'object'),
  title text generated always as (data->>'title') stored,
  term text generated always as (data->>'term') stored,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  check (octet_length(data::text) <= 2000000)
);
alter table public.gradebooks enable row level security;
revoke all on public.gradebooks from public, anon, authenticated;
grant all on public.gradebooks to service_role;

-- Compare-and-swap prevents a second tab/teacher from overwriting newer work.
create function public.axiom_save_gradebook(p_id uuid, p_revision integer, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved public.gradebooks;
begin
  if p_revision is null then
    insert into public.gradebooks(id, data) values(p_id, p_data) returning * into saved;
  else
    update public.gradebooks set data = p_data, revision = revision + 1, updated_at = now()
      where id = p_id and revision = p_revision returning * into saved;
    if not found then raise exception 'Gradebook changed or removed' using errcode = '40001'; end if;
  end if;
  return to_jsonb(saved);
end;
$$;
revoke all on function public.axiom_save_gradebook(uuid, integer, jsonb) from public, anon, authenticated;
grant execute on function public.axiom_save_gradebook(uuid, integer, jsonb) to service_role;
commit;
