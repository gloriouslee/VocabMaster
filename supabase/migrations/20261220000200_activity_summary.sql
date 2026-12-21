-- A single row per request, independent of the length of the learner's history.
-- Local days are defined by the browser's IANA time zone.
create function public.activity_summary(p_timezone text)
returns table (
  current_streak integer, best_streak integer, last_active_date date,
  answers_today integer, reviews_today integer, new_today integer, due_now integer
)
language sql stable security invoker set search_path = ''
as $$
  with calendar as (
    select (now() at time zone p_timezone)::date as today
  ), daily as (
    select (l.reviewed_at at time zone p_timezone)::date as day,
           count(*) filter (where l.source = 'study') as answers
    from public.review_logs l
    where l.user_id = (select auth.uid()) and not l.relearn
    group by 1
    union all
    select (q.created_at at time zone p_timezone)::date, sum(q.total_questions)
    from public.quiz_results q where q.user_id = (select auth.uid())
    group by 1
  ), days as (
    select day, sum(answers) as answers, day - (row_number() over (order by day))::integer as run
    from daily group by day
  ), runs as (
    select max(day) as last_day, count(*)::integer as length from days group by run
  ), today_words as (
    select l.vocabulary_id, count(*) as reviews
    from public.review_logs l, calendar c
    where l.user_id = (select auth.uid()) and not l.relearn
      and l.reviewed_at >= (c.today::timestamp at time zone p_timezone)
      and l.reviewed_at < ((c.today + 1)::timestamp at time zone p_timezone)
    group by l.vocabulary_id
  )
  select
    coalesce((select length from runs where last_day >= c.today - 1 order by last_day desc limit 1), 0),
    coalesce((select max(length) from runs), 0),
    coalesce((select max(day) from days), c.today),
    coalesce((select answers from days where day = c.today), 0)::integer,
    coalesce((select sum(reviews) from today_words), 0)::integer,
    (select count(*)::integer from today_words t where not exists (
      select from public.review_logs prev
      where prev.user_id = (select auth.uid()) and prev.vocabulary_id = t.vocabulary_id
        and not prev.relearn and prev.reviewed_at < (c.today::timestamp at time zone p_timezone)
    )),
    (select count(*)::integer from public.vocabularies v
     where v.user_id = (select auth.uid()) and v.status <> 'new'
       and v.suspended_at is null and v.next_review_at <= now())
  from calendar c;
$$;

revoke all on function public.activity_summary(text) from public, anon;
grant execute on function public.activity_summary(text) to authenticated;
