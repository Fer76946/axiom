-- Run against a disposable/staging database after the gradebook migration.
begin;
do $$
declare
  book_id uuid := gen_random_uuid();
  original jsonb := '{"title":"Gradebook fixture","term":"Semester 1","method":"points","categories":[],"students":[],"assignments":[],"scores":{}}';
  saved jsonb;
begin
  if has_table_privilege('anon', 'public.gradebooks', 'SELECT') or
     has_table_privilege('authenticated', 'public.gradebooks', 'UPDATE') or
     has_function_privilege('authenticated', 'public.axiom_save_gradebook(uuid,integer,jsonb)', 'EXECUTE') then
    raise exception 'Gradebook privileges exposed';
  end if;
  saved := public.axiom_save_gradebook(book_id, null, original);
  if (saved->>'revision')::integer <> 1 or saved->>'title' <> 'Gradebook fixture' then raise exception 'Create failed'; end if;
  saved := public.axiom_save_gradebook(book_id, 1, original || '{"title":"Updated"}'::jsonb);
  if (saved->>'revision')::integer <> 2 or saved->>'title' <> 'Updated' then raise exception 'Save failed'; end if;
  begin
    perform public.axiom_save_gradebook(book_id, 1, original);
    raise exception 'Stale save accepted';
  exception when serialization_failure then null;
  end;
  begin
    perform public.axiom_save_gradebook(book_id, null, original);
    raise exception 'Duplicate create accepted';
  exception when unique_violation then null;
  end;
  delete from public.gradebooks where id = book_id and revision = 1;
  if found then raise exception 'Stale delete accepted'; end if;
  if (select revision from public.gradebooks where id = book_id) <> 2 then raise exception 'Stale write altered data'; end if;
  delete from public.gradebooks where id = book_id and revision = 2;
  if not found then raise exception 'Current delete failed'; end if;
  begin
    perform public.axiom_save_gradebook(book_id, 2, original);
    raise exception 'Deleted book resurrected';
  exception when serialization_failure then null;
  end;
end;
$$;
rollback;
