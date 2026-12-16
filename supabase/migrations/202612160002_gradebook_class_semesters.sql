begin;
-- Applies only to newly class-scoped books; legacy all-roster books are retained.
create unique index gradebooks_class_semester_key on public.gradebooks
  ((data->>'classSubject'), (data->>'classSection'), (data->>'semester'))
  where coalesce(data->>'classSubject', '') <> '' and coalesce(data->>'classSection', '') <> ''
    and data->>'semester' in ('1', '2');
commit;
