begin;
do $$
declare saved jsonb;
begin
  if has_table_privilege('anon', 'public.class_sharing_settings', 'SELECT') or
     has_function_privilege('authenticated', 'public.axiom_save_class_sharing(text,text,integer,boolean,boolean,integer)', 'EXECUTE') then
    raise exception 'Browser sharing privileges exposed';
  end if;
  insert into public.class_sharing_settings(subject, section) values('Sharing fixture', '6A');
  if (select reports_enabled or leaderboard_enabled from public.class_sharing_settings where subject='Sharing fixture' and section='6A') then raise exception 'Sharing must default off'; end if;
  saved := public.axiom_save_class_sharing('Sharing fixture', '6A', 1, true, true, 1);
  if (saved->>'revision')::integer <> 2 or (saved->>'leaderboard_count')::integer <> 1 then raise exception 'Sharing save failed'; end if;
  begin
    perform public.axiom_save_class_sharing('Sharing fixture', '6A', 1, false, false, 3);
    raise exception 'Stale sharing save accepted';
  exception when serialization_failure then null;
  end;
  begin
    perform public.axiom_save_class_sharing('Sharing fixture', '6A', 2, true, true, 0);
    raise exception 'Invalid leaderboard count accepted';
  exception when check_violation then null;
  end;
  saved := public.axiom_save_class_sharing('Sharing fixture', '6B', null, false, false, 3);
  if (saved->>'reports_enabled')::boolean or (saved->>'leaderboard_enabled')::boolean then raise exception 'Class sharing isolation failed'; end if;
end;
$$;
rollback;
