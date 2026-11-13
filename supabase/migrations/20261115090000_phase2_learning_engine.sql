-- Phase 2 learning engine.
--
-- * Learning steps: a brand-new card rated Good comes back later in the same
--   session instead of getting a date; the second Good earns the first day.
-- * Lapses keep 30% of the old interval, ease recovers slowly, long intervals
--   get a small deterministic fuzz so cards do not clump on one day.
-- * Review logs record the context of every rating (FSRS-ready retention data).
-- * Mastered now also needs two productive successes (reverse/cloze/typing).
-- * Content columns (notes, collocations, word family, synonyms) on words and
--   shared collections; leech suspension; weak-word and retention summaries;
--   quiz outcomes 'hard' and 'recheck'; new quiz formats.
-- Keep the scheduling rules in sync with src/lib/spacedRepetition.ts.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.vocabularies
  add column lapses integer not null default 0 check (lapses >= 0),
  add column lapse_interval_days integer not null default 0 check (lapse_interval_days >= 0),
  add column suspended_at timestamptz,
  add column productive_successes integer not null default 0 check (productive_successes >= 0),
  add column notes text not null default '' check (char_length(notes) <= 2000),
  add column collocations text[] not null default '{}' check (cardinality(collocations) <= 50),
  add column word_family text[] not null default '{}' check (cardinality(word_family) <= 50),
  add column synonyms text[] not null default '{}' check (cardinality(synonyms) <= 50);

alter table public.collection_words
  add column notes text not null default '',
  add column collocations text[] not null default '{}',
  add column word_family text[] not null default '{}',
  add column synonyms text[] not null default '{}';

alter table public.review_logs
  add column interval_before integer,
  add column ease_before numeric(4, 2),
  add column elapsed_days integer,
  add column scheduled_interval integer,
  add column card_mode text check (card_mode is null or char_length(card_mode) between 1 and 40),
  add column relearn boolean not null default false;

-- Backfills. The updated_at trigger is paused so "never edited" import rows stay removable.
alter table public.vocabularies disable trigger vocabularies_set_updated_at;
update public.vocabularies v
set lapses = counted.n
from (
  select vocabulary_id, count(*)::integer as n
  from public.review_logs
  where rating = 'forgot' and source = 'study'
  group by vocabulary_id
) counted
where counted.vocabulary_id = v.id;
-- Words already mastered keep that status under the new rule.
update public.vocabularies set productive_successes = 2 where status = 'mastered';
alter table public.vocabularies enable trigger vocabularies_set_updated_at;

create index vocabularies_user_suspended_idx
  on public.vocabularies (user_id) where suspended_at is not null;

-- Quiz formats added in phase 2.
alter table public.quiz_results drop constraint if exists quiz_results_quiz_format_check;
alter table public.quiz_results add constraint quiz_results_quiz_format_check
  check (quiz_format in ('mixed', 'mcq', 'reverse', 'cloze', 'typing', 'listening', 'dictation', 'clozeTyping'));

-- ---------------------------------------------------------------------------
-- Scheduling core
-- ---------------------------------------------------------------------------
drop function public.record_vocabulary_review(uuid, public.review_rating, text);
create function public.record_vocabulary_review(
  p_vocabulary_id uuid,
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

  -- A flashcard success settles the quiz mistakes still open for this word.
  if p_source = 'study' and p_rating in ('good', 'easy') then
    update public.mistake_logs
    set resolved = true
    where vocabulary_id = p_vocabulary_id and user_id = v_user_id and not resolved;
  end if;

  return w;
end;
$$;

revoke all on function public.record_vocabulary_review(uuid, public.review_rating, text, text, boolean) from public, anon;
grant execute on function public.record_vocabulary_review(uuid, public.review_rating, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Study sessions
-- ---------------------------------------------------------------------------
drop function public.record_study_session_review(uuid, uuid, public.review_rating, integer);
create function public.record_study_session_review(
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
  -- Forgot always comes back soon; Hard never re-queues on its own.
  if p_rating = 'forgot' then
    v_gap := 4;
  end if;
  if v_gap is not null then
    v_insert := least(cardinality(s.vocabulary_ids), s.current_index + 1 + v_gap);
    s.vocabulary_ids := s.vocabulary_ids[1:v_insert] || array[p_vocabulary_id] || s.vocabulary_ids[v_insert+1:cardinality(s.vocabulary_ids)];
    s.relearn_flags := s.relearn_flags[1:v_insert] || array[true] || s.relearn_flags[v_insert+1:cardinality(s.relearn_flags)];
  end if;
  if not v_relearn then
    s.rating_counts := jsonb_set(s.rating_counts, array[p_rating::text],
      to_jsonb(coalesce((s.rating_counts ->> p_rating::text)::integer, 0) + 1));
  end if;
  update public.study_sessions set vocabulary_ids = s.vocabulary_ids,
    relearn_flags = s.relearn_flags, current_index = s.current_index + 1, rating_counts = s.rating_counts
  where id = p_session_id and user_id = v_user returning * into s;
  return s;
end;
$$;

revoke all on function public.record_study_session_review(uuid, uuid, public.review_rating, integer, text) from public, anon;
grant execute on function public.record_study_session_review(uuid, uuid, public.review_rating, integer, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Quizzes
-- ---------------------------------------------------------------------------
create or replace function public.record_quiz_attempt(
  p_score_percent integer,
  p_total_questions integer,
  p_correct_count integer,
  p_wrong_count integer,
  p_folder_ids uuid[],
  p_mistakes jsonb,
  p_reviews jsonb,
  p_quiz_source text,
  p_quiz_format text,
  p_apply_reviews boolean
)
returns public.quiz_results
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_result public.quiz_results%rowtype;
  v_review record;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if p_quiz_source not in ('random', 'weak', 'due', 'mastered') then
    raise exception 'Invalid quiz source' using errcode = '22023';
  end if;
  if p_quiz_format not in ('mixed', 'mcq', 'reverse', 'cloze', 'typing', 'listening', 'dictation', 'clozeTyping') then
    raise exception 'Invalid quiz format' using errcode = '22023';
  end if;

  if p_apply_reviews and exists (
    select 1
    from jsonb_to_recordset(coalesce(p_reviews, '[]'::jsonb)) as item(vocabulary_id uuid, rating text)
    where item.rating is null or item.rating not in ('forgot', 'hard', 'good', 'recheck')
  ) then
    raise exception 'Quiz review ratings must be forgot, hard, good or recheck' using errcode = '22023';
  end if;

  insert into public.quiz_results (
    user_id, score_percent, total_questions, correct_count, wrong_count, quiz_source, quiz_format
  ) values (
    v_user_id, p_score_percent, p_total_questions, p_correct_count, p_wrong_count, p_quiz_source, p_quiz_format
  ) returning * into v_result;

  insert into public.quiz_result_folders (quiz_result_id, folder_id, user_id)
  select v_result.id, scopes.folder_id, v_user_id
  from unnest(coalesce(p_folder_ids, '{}'::uuid[])) as scopes(folder_id)
  on conflict do nothing;

  insert into public.mistake_logs (
    user_id, vocabulary_id, word, meaning, user_answer, correct_answer
  )
  select v_user_id, mistake.vocabulary_id, mistake.word, mistake.meaning,
         mistake.user_answer, mistake.correct_answer
  from jsonb_to_recordset(coalesce(p_mistakes, '[]'::jsonb)) as mistake(
    vocabulary_id uuid,
    word text,
    meaning text,
    user_answer text,
    correct_answer text
  );

  if p_apply_reviews then
    -- One outcome per word; if repeated, prefer the most conservative one.
    for v_review in
      select item.vocabulary_id,
             (array['forgot', 'hard', 'recheck', 'good'])[min(array_position(array['forgot', 'hard', 'recheck', 'good'], item.rating))] as rating,
             (array_agg(item.card_mode) filter (where item.card_mode is not null))[1] as card_mode
      from jsonb_to_recordset(coalesce(p_reviews, '[]'::jsonb)) as item(vocabulary_id uuid, rating text, card_mode text)
      group by item.vocabulary_id
    loop
      if v_review.rating = 'recheck' then
        -- Missed before it was due: see it again tomorrow without touching interval or ease.
        update public.vocabularies
        set next_review_at = now() + interval '1 day'
        where id = v_review.vocabulary_id and user_id = v_user_id;
      else
        perform public.record_vocabulary_review(
          v_review.vocabulary_id, v_review.rating::public.review_rating, 'quiz', v_review.card_mode);
      end if;
    end loop;
  end if;

  return v_result;
end;
$$;

-- ---------------------------------------------------------------------------
-- Leeches, weak words, retention
-- ---------------------------------------------------------------------------
create function public.set_vocabulary_suspended(p_vocabulary_id uuid, p_suspended boolean)
returns public.vocabularies
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  w public.vocabularies%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  update public.vocabularies
  set suspended_at = case when p_suspended then coalesce(suspended_at, now()) else null end
  where id = p_vocabulary_id and user_id = v_user_id
  returning * into w;
  if not found then
    raise exception 'Vocabulary not found' using errcode = 'P0002';
  end if;
  return w;
end;
$$;

-- Words with a flashcard lapse in the last 60 days or an unresolved quiz mistake,
-- with the run of Good/Easy answers since the last lapse (relearn passes excluded).
create function public.weak_word_stats()
returns table (
  vocabulary_id uuid,
  recent_lapses integer,
  good_streak_since_lapse integer,
  open_mistakes integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with logs as (
    select l.vocabulary_id, l.rating, l.reviewed_at
    from public.review_logs l
    where l.user_id = (select auth.uid()) and l.source = 'study' and not l.relearn
  ),
  lapses as (
    select vocabulary_id,
           count(*) filter (where reviewed_at >= now() - interval '60 days')::integer as recent,
           max(reviewed_at) as last_lapse_at
    from logs
    where rating = 'forgot'
    group by vocabulary_id
  ),
  streaks as (
    select l.vocabulary_id, count(*)::integer as streak
    from logs l
    left join lapses lp on lp.vocabulary_id = l.vocabulary_id
    where l.rating in ('good', 'easy') and (lp.last_lapse_at is null or l.reviewed_at > lp.last_lapse_at)
    group by l.vocabulary_id
  ),
  mistakes as (
    select m.vocabulary_id, count(*)::integer as open
    from public.mistake_logs m
    where m.user_id = (select auth.uid()) and not m.resolved and m.vocabulary_id is not null
    group by m.vocabulary_id
  )
  select v.id, coalesce(lp.recent, 0), coalesce(s.streak, 0), coalesce(m.open, 0)
  from public.vocabularies v
  left join lapses lp on lp.vocabulary_id = v.id
  left join streaks s on s.vocabulary_id = v.id
  left join mistakes m on m.vocabulary_id = v.id
  where v.user_id = (select auth.uid())
    and (coalesce(lp.recent, 0) > 0 or coalesce(m.open, 0) > 0);
$$;

-- How often scheduled reviews were remembered, by the interval they were scheduled at.
create function public.review_retention_summary()
returns table (bucket text, reviews integer, remembered integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select buckets.bucket,
         count(l.id)::integer,
         count(l.id) filter (where l.rating <> 'forgot')::integer
  from (values ('1-3', 1, 3), ('4-10', 4, 10), ('11-30', 11, 30), ('31+', 31, null)) as buckets(bucket, lo, hi)
  left join public.review_logs l
    on l.user_id = (select auth.uid())
   and l.interval_before >= buckets.lo
   and (buckets.hi is null or l.interval_before <= buckets.hi)
  group by buckets.bucket, buckets.lo
  order by buckets.lo;
$$;

revoke all on function
  public.set_vocabulary_suspended(uuid, boolean),
  public.weak_word_stats(),
  public.review_retention_summary()
  from public, anon;
grant execute on function
  public.set_vocabulary_suspended(uuid, boolean),
  public.weak_word_stats(),
  public.review_retention_summary()
  to authenticated;

-- ---------------------------------------------------------------------------
-- Imports carry the content columns
-- ---------------------------------------------------------------------------
create or replace function public.create_vocabulary_import_batch(
  p_file_name text,
  p_vocabulary_rows jsonb,
  p_created_folders jsonb default '[]'::jsonb
)
returns public.vocabulary_import_batches
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_batch public.vocabulary_import_batches%rowtype;
  v_row_count integer;
  v_folder_ids uuid[] := '{}'::uuid[];
  v_folder record;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if jsonb_typeof(p_vocabulary_rows) <> 'array' then
    raise exception 'Import rows must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_created_folders, '[]'::jsonb)) <> 'array' then
    raise exception 'Created folders must be a JSON array' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_created_folders, '[]'::jsonb)) > 10000 then
    raise exception 'An import may create at most 10000 folders' using errcode = '22023';
  end if;
  v_row_count := jsonb_array_length(p_vocabulary_rows);
  if v_row_count < 1 or v_row_count > 10000 then
    raise exception 'An import batch must contain between 1 and 10000 words' using errcode = '22023';
  end if;

  insert into public.vocabulary_import_batches (user_id, file_name, word_count)
  values (
    v_user_id,
    left(coalesce(nullif(trim(p_file_name), ''), 'Vocabulary import'), 255),
    v_row_count
  ) returning * into v_batch;

  -- Parents must exist before their children, so keep the client's order.
  for v_folder in
    select
      (item.value ->> 'id')::uuid as id,
      left(trim(item.value ->> 'name'), 120) as name,
      (item.value ->> 'parent_id')::uuid as parent_id
    from jsonb_array_elements(coalesce(p_created_folders, '[]'::jsonb)) with ordinality as item(value, position)
    order by item.position
  loop
    if coalesce(v_folder.name, '') <> '' then
      -- The (parent_id, user_id) foreign key rejects parents owned by someone else.
      insert into public.folders (id, user_id, name, parent_id)
      values (v_folder.id, v_user_id, v_folder.name, v_folder.parent_id);
      v_folder_ids := array_append(v_folder_ids, v_folder.id);
    end if;
  end loop;

  update public.vocabulary_import_batches
  set created_folder_ids = v_folder_ids
  where id = v_batch.id and user_id = v_user_id
  returning * into v_batch;

  insert into public.vocabularies (
    user_id, folder_id, word, meaning, word_type, phonetic, level, example,
    notes, collocations, word_family, synonyms,
    status, next_review_at, interval_days, repetitions, ease_factor,
    last_reviewed_at, import_batch_id
  )
  select
    v_user_id,
    rows.folder_id,
    rows.word,
    rows.meaning,
    coalesce(rows.word_type, 'other'::public.word_type),
    coalesce(rows.phonetic, ''),
    coalesce(rows.level, 'Band 6.5'),
    coalesce(rows.example, ''),
    coalesce(rows.notes, ''),
    coalesce(rows.collocations, '{}'),
    coalesce(rows.word_family, '{}'),
    coalesce(rows.synonyms, '{}'),
    coalesce(rows.status, 'new'::public.vocab_status),
    coalesce(rows.next_review_at, now()),
    coalesce(rows.interval_days, 0),
    coalesce(rows.repetitions, 0),
    coalesce(rows.ease_factor, 2.5),
    rows.last_reviewed_at,
    v_batch.id
  from jsonb_to_recordset(p_vocabulary_rows) as rows (
    folder_id uuid,
    word text,
    meaning text,
    word_type public.word_type,
    phonetic text,
    level text,
    example text,
    notes text,
    collocations text[],
    word_family text[],
    synonyms text[],
    status public.vocab_status,
    next_review_at timestamptz,
    interval_days integer,
    repetitions integer,
    ease_factor numeric,
    last_reviewed_at timestamptz
  );

  return v_batch;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shared collections carry the content columns
-- ---------------------------------------------------------------------------
create or replace function public.publish_collection(
  p_folder_id uuid,
  p_title text,
  p_description text,
  p_level text,
  p_tags text[],
  p_visibility public.collection_visibility,
  p_author_name text,
  p_author_avatar text
)
returns public.collections
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_collection public.collections%rowtype;
  v_count integer;
  v_hash text;
  v_tags text[];
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (select 1 from public.folders where id = p_folder_id and user_id = v_user_id) then
    raise exception 'Folder not found' using errcode = 'P0002';
  end if;

  with distinct_words as (
    select distinct on (lower(v.word)) v.word, v.meaning, v.word_type, v.phonetic, v.example,
           v.notes, v.collocations, v.word_family, v.synonyms
    from public.vocabularies v
    where v.user_id = v_user_id
      and v.folder_id in (select public.folder_tree_ids(v_user_id, p_folder_id))
    order by lower(v.word), v.created_at, v.id
  )
  select count(*),
         md5(coalesce(string_agg(
           lower(word) || '|' || meaning || '|' || word_type::text || '|' || phonetic || '|' || example
             || '|' || notes || '|' || array_to_string(collocations, ',') || '|' || array_to_string(word_family, ',')
             || '|' || array_to_string(synonyms, ','),
           E'\n' order by lower(word)), ''))
  into v_count, v_hash
  from distinct_words;

  if p_visibility <> 'private' and v_count < 5 then
    raise exception 'A shared collection needs at least 5 words';
  end if;
  if v_count > 2000 then
    raise exception 'A collection can hold at most 2000 words';
  end if;

  -- Keep the first five distinct tags in the order the author typed them.
  select coalesce(array_agg(cleaned.tag order by cleaned.first_position), '{}') into v_tags
  from (
    select left(lower(trim(u.t)), 24) as tag, min(u.ord) as first_position
    from unnest(coalesce(p_tags, '{}')) with ordinality as u(t, ord)
    where trim(u.t) <> ''
    group by 1
    order by min(u.ord)
    limit 5
  ) cleaned;

  insert into public.public_profiles (user_id, display_name, avatar_url)
  values (v_user_id, left(coalesce(nullif(trim(p_author_name), ''), 'Learner'), 40), left(nullif(trim(p_author_avatar), ''), 500))
  on conflict (user_id) do update
    set display_name = excluded.display_name, avatar_url = excluded.avatar_url, updated_at = now();

  insert into public.collections (
    owner_id, source_folder_id, title, description, level, tags, visibility,
    word_count, content_hash, published_at
  ) values (
    v_user_id, p_folder_id, trim(p_title), coalesce(p_description, ''), coalesce(p_level, 'All levels'), v_tags,
    p_visibility, v_count, v_hash, case when p_visibility = 'private' then null else now() end
  )
  on conflict (source_folder_id) do update set
    title = excluded.title,
    description = excluded.description,
    level = excluded.level,
    tags = excluded.tags,
    visibility = excluded.visibility,
    word_count = excluded.word_count,
    version = case when public.collections.content_hash is distinct from excluded.content_hash
                   then public.collections.version + 1 else public.collections.version end,
    content_hash = excluded.content_hash,
    published_at = case when excluded.visibility = 'private' then null
                        else coalesce(public.collections.published_at, now()) end
  returning * into v_collection;

  delete from public.collection_words where collection_id = v_collection.id;
  insert into public.collection_words (
    collection_id, position, word, meaning, word_type, phonetic, level, example,
    notes, collocations, word_family, synonyms
  )
  select v_collection.id, row_number() over (order by d.created_at, d.id), d.word, d.meaning, d.word_type,
         d.phonetic, d.level, d.example, d.notes, d.collocations, d.word_family, d.synonyms
  from (
    select distinct on (lower(v.word)) v.*
    from public.vocabularies v
    where v.user_id = v_user_id
      and v.folder_id in (select public.folder_tree_ids(v_user_id, p_folder_id))
    order by lower(v.word), v.created_at, v.id
  ) d;

  return v_collection;
end;
$$;

create or replace function public.subscribe_to_collection(p_collection_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_collection public.collections%rowtype;
  v_folder_id uuid;
  v_added integer;
  v_total integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_collection
  from public.collections
  where id = p_collection_id and visibility in ('public', 'unlisted');
  if not found then
    raise exception 'Collection not found' using errcode = 'P0002';
  end if;
  if v_collection.owner_id = v_user_id then
    raise exception 'This is your own collection';
  end if;
  if exists (
    select 1 from public.collection_subscriptions
    where collection_id = p_collection_id and subscriber_id = v_user_id
  ) then
    raise exception 'You are already subscribed to this collection';
  end if;

  insert into public.folders (user_id, name)
  values (v_user_id, left(v_collection.title, 120))
  returning id into v_folder_id;

  -- Words the learner already has (in any folder) are skipped so nothing is studied twice.
  insert into public.vocabularies (
    user_id, folder_id, word, meaning, word_type, phonetic, level, example,
    notes, collocations, word_family, synonyms
  )
  select v_user_id, v_folder_id, w.word, w.meaning, w.word_type, w.phonetic,
         case when w.level = '' then 'Band 6.5' else w.level end, w.example,
         w.notes, w.collocations, w.word_family, w.synonyms
  from public.collection_words w
  where w.collection_id = v_collection.id
    and not exists (
      select 1 from public.vocabularies v where v.user_id = v_user_id and lower(v.word) = lower(w.word)
    )
  order by w.position;
  get diagnostics v_added = row_count;

  select count(*) into v_total from public.collection_words where collection_id = v_collection.id;

  insert into public.collection_subscriptions (collection_id, subscriber_id, local_folder_id, synced_version)
  values (v_collection.id, v_user_id, v_folder_id, v_collection.version);

  return jsonb_build_object('folder_id', v_folder_id, 'added', v_added, 'skipped', v_total - v_added);
end;
$$;

create or replace function public.sync_subscription(p_collection_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
  v_subscription public.collection_subscriptions%rowtype;
  v_collection public.collections%rowtype;
  v_folder_id uuid;
  v_added integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into v_subscription
  from public.collection_subscriptions
  where collection_id = p_collection_id and subscriber_id = v_user_id
  for update;
  if not found then
    raise exception 'You are not subscribed to this collection' using errcode = 'P0002';
  end if;

  select * into v_collection
  from public.collections
  where id = p_collection_id and visibility in ('public', 'unlisted');
  if not found then
    raise exception 'The author is no longer sharing this collection' using errcode = 'P0002';
  end if;

  v_folder_id := v_subscription.local_folder_id;
  if v_folder_id is null or not exists (
    select 1 from public.folders where id = v_folder_id and user_id = v_user_id
  ) then
    insert into public.folders (user_id, name)
    values (v_user_id, left(v_collection.title, 120))
    returning id into v_folder_id;
  end if;

  insert into public.vocabularies (
    user_id, folder_id, word, meaning, word_type, phonetic, level, example,
    notes, collocations, word_family, synonyms
  )
  select v_user_id, v_folder_id, w.word, w.meaning, w.word_type, w.phonetic,
         case when w.level = '' then 'Band 6.5' else w.level end, w.example,
         w.notes, w.collocations, w.word_family, w.synonyms
  from public.collection_words w
  where w.collection_id = v_collection.id
    and not exists (
      select 1 from public.vocabularies v where v.user_id = v_user_id and lower(v.word) = lower(w.word)
    )
  order by w.position;
  get diagnostics v_added = row_count;

  update public.collection_subscriptions
  set synced_version = v_collection.version, last_synced_at = now(), local_folder_id = v_folder_id
  where id = v_subscription.id;

  return jsonb_build_object('folder_id', v_folder_id, 'added', v_added);
end;
$$;

-- The preview returns the new columns too, so the return type changes (drop + create).
drop function public.get_collection_words(uuid, integer);
create function public.get_collection_words(p_collection_id uuid, p_limit integer default 20)
returns table (
  "position" integer,
  word text,
  meaning text,
  word_type public.word_type,
  phonetic text,
  level text,
  example text,
  notes text,
  collocations text[],
  word_family text[],
  synonyms text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select w.position, w.word, w.meaning, w.word_type, w.phonetic, w.level, w.example,
         w.notes, w.collocations, w.word_family, w.synonyms
  from public.collection_words w
  join public.collections c on c.id = w.collection_id
  where (select auth.uid()) is not null
    and w.collection_id = p_collection_id
    and (c.visibility in ('public', 'unlisted') or c.owner_id = (select auth.uid()))
  order by w.position
  limit least(greatest(coalesce(p_limit, 20), 1), 200);
$$;

revoke all on function public.get_collection_words(uuid, integer) from public, anon;
grant execute on function public.get_collection_words(uuid, integer) to authenticated;
