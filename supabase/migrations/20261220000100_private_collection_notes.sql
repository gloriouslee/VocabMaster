-- Keep the legacy preview column for existing clients, but never store personal
-- notes in a shared snapshot. Do not modify anyone's library or original notes.
update public.collection_words set notes = '' where notes <> '';
alter table public.collection_words add constraint collection_notes_private check (notes = '');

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

  -- Revoking access never needs to rebuild or validate the current folder.
  if p_visibility = 'private' then
    update public.collections set visibility = 'private', published_at = null
    where owner_id = v_user_id and source_folder_id = p_folder_id and visibility <> 'private'
    returning * into v_collection;
    if found then return v_collection; end if;
  end if;

  with distinct_words as (
    select distinct on (lower(v.word)) v.word, v.meaning, v.word_type, v.phonetic, v.example,
           v.level, v.collocations, v.word_family, v.synonyms
    from public.vocabularies v
    where v.user_id = v_user_id
      and v.folder_id in (select public.folder_tree_ids(v_user_id, p_folder_id))
    order by lower(v.word), v.created_at, v.id
  )
  select count(*),
         md5(coalesce(string_agg(
           lower(word) || '|' || meaning || '|' || word_type::text || '|' || phonetic || '|' || example
             || '|' || level || '|' || array_to_string(collocations, ',') || '|' || array_to_string(word_family, ',')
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
    collocations, word_family, synonyms
  )
  select v_collection.id, row_number() over (order by d.created_at, d.id), d.word, d.meaning, d.word_type,
         d.phonetic, d.level, d.example, d.collocations, d.word_family, d.synonyms
  from (
    select distinct on (lower(v.word)) v.id, v.created_at, v.word, v.meaning, v.word_type,
           v.phonetic, v.level, v.example, v.collocations, v.word_family, v.synonyms
    from public.vocabularies v
    where v.user_id = v_user_id
      and v.folder_id in (select public.folder_tree_ids(v_user_id, p_folder_id))
    order by lower(v.word), v.created_at, v.id
  ) d;

  return v_collection;
end;
$$;

-- A new client must fail closed when deployed before this migration.
create or replace function public.publish_collection_safe(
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
language sql security invoker set search_path = ''
as $$
  select public.publish_collection(p_folder_id, p_title, p_description, p_level,
    p_tags, p_visibility, p_author_name, p_author_avatar);
$$;

revoke all on function public.publish_collection_safe(uuid, text, text, text, text[], public.collection_visibility, text, text) from public, anon;
grant execute on function public.publish_collection_safe(uuid, text, text, text, text[], public.collection_visibility, text, text) to authenticated;
