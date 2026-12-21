-- Persist the reason for a repeat at the same index as its relearn flag.
-- Older sessions have no reliable reason recorded, so keep their original behaviour.
alter table public.study_sessions add column learning_flags boolean[] not null default '{}';

create or replace function public.record_study_session_review(
  p_session_id uuid,
  p_vocabulary_id uuid,
  p_rating public.review_rating,
  p_expected_index integer default null,
  p_card_mode text default null
)
returns public.study_sessions
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user uuid := (select auth.uid());
  s public.study_sessions%rowtype;
  w public.vocabularies%rowtype;
  v_relearn boolean;
  v_gap integer;
  v_insert integer;
begin
  if v_user is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  select * into s from public.study_sessions where id = p_session_id and user_id = v_user for update;
  if not found then raise exception 'Study session not found' using errcode = 'P0002'; end if;
  if p_rating is null or s.current_index >= cardinality(s.vocabulary_ids)
    or s.vocabulary_ids[s.current_index + 1] <> p_vocabulary_id
    or (p_expected_index is not null and p_expected_index <> s.current_index) then
    raise exception 'Study session is out of date' using errcode = '40001';
  end if;
  v_relearn := s.relearn_flags[s.current_index + 1];
  select * into w from public.vocabularies where id = p_vocabulary_id and user_id = v_user for update;
  if not found then raise exception 'Vocabulary not found' using errcode = 'P0002'; end if;

  if not s.practice_only then
    if v_relearn then
      perform public.record_vocabulary_review(p_vocabulary_id, p_rating, 'study', p_card_mode, true);
    elsif w.status = 'new' or w.next_review_at <= now() then
      -- Another tab may already have reviewed this word. Do not advance it early.
      w := public.record_vocabulary_review(p_vocabulary_id, p_rating, 'study', p_card_mode, false);
      if p_rating in ('good', 'hard') and w.interval_days = 0 then
        -- Learning step: no date yet, so the card returns later in this session.
        v_gap := 10;
      end if;
    end if;
  end if;
  -- A second look at a new card is distinct from retrying a forgotten card.
  if p_rating = 'forgot' then
    v_gap := 4;
  end if;
  if v_gap is not null then
    v_insert := least(cardinality(s.vocabulary_ids), s.current_index + 1 + v_gap);
    if cardinality(s.learning_flags) <> cardinality(s.vocabulary_ids) then
      s.learning_flags := array_fill(false, array[cardinality(s.vocabulary_ids)]);
    end if;
    s.learning_flags := s.learning_flags[1:v_insert] || array[p_rating <> 'forgot'] || s.learning_flags[v_insert+1:cardinality(s.learning_flags)];
    s.vocabulary_ids := s.vocabulary_ids[1:v_insert] || array[p_vocabulary_id] || s.vocabulary_ids[v_insert+1:cardinality(s.vocabulary_ids)];
    s.relearn_flags := s.relearn_flags[1:v_insert] || array[true] || s.relearn_flags[v_insert+1:cardinality(s.relearn_flags)];
  end if;
  if not v_relearn then
    s.rating_counts := jsonb_set(s.rating_counts, array[p_rating::text],
      to_jsonb(coalesce((s.rating_counts ->> p_rating::text)::integer, 0) + 1));
  end if;
  update public.study_sessions set vocabulary_ids = s.vocabulary_ids, learning_flags = s.learning_flags,
    relearn_flags = s.relearn_flags, current_index = s.current_index + 1, rating_counts = s.rating_counts
  where id = p_session_id and user_id = v_user returning * into s;
  return s;
end;
$$;

-- Moving a backlog and undoing the move both compare the expected dates.
-- Roll the whole operation back if another device changed even one card.
create function public.reschedule_reviews(p_changes jsonb)
returns integer language plpgsql security invoker set search_path = ''
as $$
declare
  n integer;
begin
  update public.vocabularies v set next_review_at = c.target
  from jsonb_to_recordset(p_changes) as c(id uuid, expected timestamptz, target timestamptz)
  where v.user_id = (select auth.uid()) and v.id = c.id
    and v.status <> 'new' and v.suspended_at is null and v.next_review_at = c.expected;
  get diagnostics n = row_count;
  if n <> jsonb_array_length(p_changes) then
    raise exception 'Review dates changed. Reload before rescheduling.' using errcode = '40001';
  end if;
  return n;
end;
$$;

revoke all on function public.reschedule_reviews(jsonb) from public, anon;
grant execute on function public.reschedule_reviews(jsonb) to authenticated;
