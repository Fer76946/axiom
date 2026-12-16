begin;
do $$
declare first_id uuid := gen_random_uuid(); second_id uuid := gen_random_uuid(); payload jsonb := '{"title":"Fixture","term":"1st Semester","semester":"1","classSubject":"SQL fixture subject","classSection":"6A"}';
begin
  perform public.axiom_save_gradebook(first_id, null, payload);
  perform public.axiom_save_gradebook(second_id, null, payload || '{"semester":"2","term":"2nd Semester"}'::jsonb);
  begin
    perform public.axiom_save_gradebook(gen_random_uuid(), null, payload);
    raise exception 'Duplicate class-semester book accepted';
  exception when unique_violation then null;
  end;
  if (select count(*) from public.gradebooks where data->>'classSubject' = 'SQL fixture subject') <> 2 then raise exception 'Semester isolation failed'; end if;
end;
$$;
rollback;
