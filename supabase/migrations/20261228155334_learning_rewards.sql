-- Count each vocabulary entry once per local day, across both activities.
-- Quiz-generated review logs and flashcard relearning steps never earn extra credit.
create function public.learning_rewards(p_timezone text, p_goal integer)
returns table (total_credits integer, today_credits integer, best_quiz_day integer, active_days integer, challenge_ids uuid[])
language sql stable security invoker set search_path = ''
as $$
  with calendar as (
    select (now() at time zone p_timezone)::date as today
  ), earned as (
    select (l.reviewed_at at time zone p_timezone)::date as day,
           l.vocabulary_id::text as word_id, false as quiz
    from public.review_logs l
    where l.user_id = (select auth.uid()) and l.source = 'study' and not l.relearn
    union all
    select (q.created_at at time zone p_timezone)::date, a->>'vocabulary_id', true
    from public.quiz_results q
    cross join lateral jsonb_array_elements(
      case when jsonb_typeof(q.answer_details) = 'array' then q.answer_details else '[]'::jsonb end
    ) a
    where q.user_id = (select auth.uid())
      and a @> '{"correct":true,"hinted":false,"flagged":false}'::jsonb
      and nullif(a->>'vocabulary_id', '') is not null
  ), daily as (
    select day, count(distinct word_id) as credits,
           count(distinct word_id) filter (where quiz) as quiz_words
    from earned group by day
  ), totals as (
    select coalesce(sum(credits), 0)::integer as total,
           coalesce(sum(credits) filter (where day = (select today from calendar)), 0)::integer as today_count,
           coalesce(max(quiz_words), 0)::integer as best, count(*)::integer as days
    from daily
  )
  select t.total, t.today_count, t.best, t.days, array(
    select v.id from public.vocabularies v
    where v.user_id = (select auth.uid()) and v.suspended_at is null
      and not exists (select from earned e where e.word_id = v.id::text and e.day = (select today from calendar))
    order by (v.status <> 'new' and v.next_review_at <= now()) desc, v.next_review_at, v.id
    limit greatest(0, least(p_goal, 20) - t.today_count)
  ) from totals t;
$$;

revoke all on function public.learning_rewards(text, integer) from public, anon;
grant execute on function public.learning_rewards(text, integer) to authenticated;
