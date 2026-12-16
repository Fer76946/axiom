begin;
create table public.class_sharing_settings (
  subject text not null check (length(subject) between 1 and 120),
  section text not null check (length(section) between 1 and 120),
  reports_enabled boolean not null default false,
  leaderboard_enabled boolean not null default false,
  leaderboard_count integer not null default 3 check (leaderboard_count between 1 and 100),
  revision integer not null default 1 check (revision > 0),
  primary key (subject, section)
);
alter table public.class_sharing_settings enable row level security;
revoke all on public.class_sharing_settings from public, anon, authenticated;
grant all on public.class_sharing_settings to service_role;
create function public.axiom_save_class_sharing(p_subject text, p_section text, p_revision integer, p_reports boolean, p_leaders boolean, p_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare saved public.class_sharing_settings;
begin
  if p_revision is null then
    insert into public.class_sharing_settings(subject, section, reports_enabled, leaderboard_enabled, leaderboard_count)
      values(p_subject, p_section, p_reports, p_leaders, p_count) returning * into saved;
  else
    update public.class_sharing_settings set reports_enabled=p_reports, leaderboard_enabled=p_leaders, leaderboard_count=p_count, revision=revision+1
      where subject=p_subject and section=p_section and revision=p_revision returning * into saved;
    if not found then raise exception 'Sharing settings changed' using errcode='40001'; end if;
  end if;
  return to_jsonb(saved);
end;
$$;
revoke all on function public.axiom_save_class_sharing(text,text,integer,boolean,boolean,integer) from public,anon,authenticated;
grant execute on function public.axiom_save_class_sharing(text,text,integer,boolean,boolean,integer) to service_role;
commit;
