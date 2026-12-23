-- Track the skill that was missed. Never guess the format of a legacy mistake.
alter table public.mistake_logs add column question_type text;
alter table public.quiz_results
  add column attempt_id uuid,
  add column answer_details jsonb not null default '[]'::jsonb,
  add constraint quiz_attempt_once unique(user_id, attempt_id);

create or replace function public.record_vocabulary_review(p_vocabulary_id uuid,
  p_rating public.review_rating,
  p_source text default 'study',
  p_card_mode text default null,
  p_relearn boolean default false
)
returns public.vocabularies
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  w public.vocabularies%rowtype;
  v_interval_days integer;
  v_repetitions integer;
  v_ease numeric(4, 2);
  v_status public.vocab_status;
  v_lapses integer;
  v_lapse_interval integer;
  v_productive integer;
  v_learning boolean;
  v_graduate boolean;
  v_elapsed integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_source not in ('study', 'quiz') then
    raise exception 'Invalid review source' using errcode = '22023';
  end if;

  select * into w
  from public.vocabularies
  where id = p_vocabulary_id and user_id = v_user_id
  for update;
  if not found then
    raise exception 'Vocabulary not found' using errcode = 'P0002';
  end if;

  -- Quiz successes advance only new or due words; another tab may have reviewed it already.
  if p_source = 'quiz' and p_rating <> 'forgot' and w.status <> 'new' and w.next_review_at > now() then
    return w;
  end if;
  -- A relearn step on a card that already has a date (another tab scheduled it) leaves it alone.
  if p_relearn and w.interval_days >= 1 then
    return w;
  end if;

  v_ease := w.ease_factor;
  v_repetitions := w.repetitions;
  v_lapses := w.lapses;
  v_lapse_interval := w.lapse_interval_days;
  v_productive := w.productive_successes;
  v_learning := w.interval_days = 0;
  -- A learning card earns its first date on the relearn pass of a study session, or at once from a quiz.
  v_graduate := p_relearn or p_source = 'quiz';

  case p_rating
    when 'forgot' then
      v_interval_days := 0;
      v_repetitions := 0;
      if not v_learning then
        -- Lapse: keep 30% of the old interval for after relearning. The counter is
        -- flashcard-only; quiz misses are already tracked in mistake_logs.
        if p_source = 'study' then
          v_lapses := v_lapses + 1;
        end if;
        v_lapse_interval := greatest(1, floor(w.interval_days * 0.3)::integer);
        v_ease := greatest(1.3, v_ease - 0.2);
      end if;
    when 'hard' then
      if v_learning then
        -- Hard on a learning card behaves like Good without the ease change.
        v_interval_days := case when v_graduate then greatest(1, v_lapse_interval) else 0 end;
        v_repetitions := case when v_graduate then 1 else 0 end;
      else
        v_interval_days := greatest(w.interval_days + 1, round(w.interval_days * 1.2)::integer);
        v_repetitions := w.repetitions + 1;
        v_ease := greatest(1.3, v_ease - 0.15);
      end if;
    when 'good' then
      -- Ease recovery: every Good wins back a little of what lapses took.
      if v_ease < 2.5 then
        v_ease := least(2.5, v_ease + 0.05);
      end if;
      if v_learning then
        v_interval_days := case when v_graduate then greatest(1, v_lapse_interval) else 0 end;
        v_repetitions := case when v_graduate then 1 else 0 end;
      elsif w.repetitions <= 1 then
        v_interval_days := greatest(3, w.interval_days + 1);
        v_repetitions := w.repetitions + 1;
      else
        v_interval_days := greatest(w.interval_days + 1, round(w.interval_days * v_ease)::integer);
        v_repetitions := w.repetitions + 1;
      end if;
    when 'easy' then
      if v_learning then
        -- Easy on a new card skips the learning step; a relearn pass graduates at the lapse interval.
        v_interval_days := case when p_relearn then greatest(1, v_lapse_interval) else 4 end;
        v_repetitions := 1;
      elsif w.repetitions <= 1 then
        v_interval_days := greatest(7, w.interval_days + 1);
        v_repetitions := w.repetitions + 1;
      else
        v_interval_days := greatest(w.interval_days + 1, round(w.interval_days * v_ease * 1.3)::integer);
        v_repetitions := w.repetitions + 1;
      end if;
      v_ease := least(3, v_ease + 0.15);
  end case;

  if v_interval_days >= 1 then
    -- The stored lapse interval is spent once the card has a date again.
    v_lapse_interval := 0;
  end if;
  if v_interval_days >= 3 then
    -- Fuzz of up to 7% either way so cards learned together do not all return on the same day.
    v_interval_days := greatest(1, round(v_interval_days * (1 + ((abs(hashtext(w.id::text || v_repetitions::text)) % 15) - 7) / 100.0))::integer);
  end if;
  v_interval_days := least(365, v_interval_days);

  if p_rating in ('good', 'easy') and not p_relearn
    and p_card_mode in ('reverse', 'cloze', 'collocationCloze', 'typing', 'dictation', 'clozeTyping') then
    v_productive := v_productive + 1;
  end if;
  v_status := case when v_interval_days >= 21 and v_productive >= 2 then 'mastered' else 'learning' end;
  v_elapsed := case when w.last_reviewed_at is null then null
    else floor(extract(epoch from (now() - w.last_reviewed_at)) / 86400)::integer end;

  insert into public.review_logs (
    user_id, vocabulary_id, rating, source,
    interval_before, ease_before, elapsed_days, scheduled_interval, card_mode, relearn
  ) values (
    v_user_id, p_vocabulary_id, p_rating, p_source,
    w.interval_days, w.ease_factor, v_elapsed, v_interval_days, p_card_mode, p_relearn
  );

  update public.vocabularies
  set status = v_status,
      next_review_at = now() + make_interval(days => v_interval_days),
      interval_days = v_interval_days,
      repetitions = v_repetitions,
      ease_factor = v_ease,
      lapses = v_lapses,
      lapse_interval_days = v_lapse_interval,
      productive_successes = v_productive,
      last_reviewed_at = now()
  where id = p_vocabulary_id and user_id = v_user_id
  returning * into w;

  -- Match the skill demonstrated. Unknown legacy formats require manual resolution.
  if p_source = 'study' and p_rating in ('good', 'easy') then
    update public.mistake_logs
    set resolved = true
    where vocabulary_id = p_vocabulary_id and user_id = v_user_id and not resolved
      and question_type = case p_card_mode
        when 'classic' then 'mcq' when 'reverse' then 'reverse'
        when 'typing' then 'typing' when 'cloze' then 'cloze' end;
  end if;

  return w;
end;
$$;

-- A retry after a network timeout returns the first result, including for a quick check.
-- Keep the previous RPC callable by clients still open during the rollout.
create function public.save_quiz_once(
  p_attempt_id uuid, p_folder_ids uuid[], p_quiz_source text, p_quiz_format text,
  p_answers jsonb, p_reviews jsonb
) returns public.quiz_results
language plpgsql security invoker set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  result public.quiz_results%rowtype;
  total integer;
  correct integer;
  eligible jsonb;
  v_review record;
begin
  if uid is null or p_attempt_id is null then
    raise exception 'Sign in and try again' using errcode = '28000';
  end if;
  if p_quiz_source not in ('random','weak','due','mastered')
     or p_quiz_format not in ('mixed','mcq','reverse','cloze','typing','listening','dictation','clozeTyping') then
    raise exception 'Invalid quiz configuration' using errcode = '22023';
  end if;

  select count(*), count(*) filter (where a.correct) into total, correct
  from jsonb_to_recordset(p_answers) a(correct boolean, flagged boolean) where not a.flagged;
  if total = 0 then raise exception 'No scorable answers' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(r), '[]'::jsonb) into eligible
  from jsonb_array_elements(p_reviews) r
  where exists (
    select from jsonb_to_recordset(p_answers) a(vocabulary_id uuid, mode text, flagged boolean, hinted boolean, correct boolean)
    join public.vocabularies v on v.user_id = uid and v.id = a.vocabulary_id and v.suspended_at is null
    where a.vocabulary_id = (r->>'vocabulary_id')::uuid and a.mode = r->>'card_mode'
      and not a.flagged and not (a.hinted and a.correct)
  );

  -- Quiz history is append-only. Claim this attempt before applying any side effects.
  insert into public.quiz_results(user_id, attempt_id, score_percent, total_questions,
    correct_count, wrong_count, quiz_source, quiz_format, answer_details)
  values(uid, p_attempt_id, round(100.0 * correct / total)::integer, total,
    correct, total - correct, p_quiz_source, p_quiz_format,
    (select jsonb_agg(a - 'response' - 'answer') from jsonb_array_elements(p_answers) a))
  on conflict (user_id, attempt_id) do nothing returning * into result;
  if not found then
    select * into strict result from public.quiz_results where user_id = uid and attempt_id = p_attempt_id;
    return result;
  end if;

  insert into public.quiz_result_folders(quiz_result_id, folder_id, user_id)
  select result.id, f.id, uid from unnest(p_folder_ids) f(id) on conflict do nothing;

  update public.mistake_logs m set resolved = true
  from jsonb_to_recordset(p_answers) a(vocabulary_id uuid, mode text, correct boolean, hinted boolean, flagged boolean)
  where m.user_id = uid and not m.resolved and m.vocabulary_id = a.vocabulary_id
    and m.question_type = a.mode and a.correct and not a.hinted and not a.flagged;

  insert into public.mistake_logs(user_id, vocabulary_id, word, meaning, user_answer, correct_answer, question_type)
  select uid, v.id, v.word, v.meaning, a.response, a.answer, a.mode
  from jsonb_to_recordset(p_answers) a(vocabulary_id uuid, mode text, correct boolean, flagged boolean, response text, answer text)
  join public.vocabularies v on v.user_id = uid and v.id = a.vocabulary_id
  where not a.correct and not a.flagged;

  if jsonb_array_length(eligible) > 0 then
    -- One outcome per word; if repeated, prefer the most conservative one.
    for v_review in
      select item.vocabulary_id,
             (array['forgot', 'hard', 'recheck', 'good'])[min(array_position(array['forgot', 'hard', 'recheck', 'good'], item.rating))] as rating,
             (array_agg(item.card_mode) filter (where item.card_mode is not null))[1] as card_mode
      from jsonb_to_recordset(coalesce(eligible, '[]'::jsonb)) as item(vocabulary_id uuid, rating text, card_mode text)
      group by item.vocabulary_id
    loop
      if v_review.rating = 'recheck' then
        -- Missed before it was due: see it again tomorrow without touching interval or ease.
        update public.vocabularies
        set next_review_at = now() + interval '1 day'
        where id = v_review.vocabulary_id and user_id = uid;
      else
        perform public.record_vocabulary_review(
          v_review.vocabulary_id, v_review.rating::public.review_rating, 'quiz', v_review.card_mode);
      end if;
    end loop;
  end if;

  return result;
end;
$$;

revoke all on function public.save_quiz_once(uuid,uuid[],text,text,jsonb,jsonb) from public, anon;
grant execute on function public.save_quiz_once(uuid,uuid[],text,text,jsonb,jsonb) to authenticated;
