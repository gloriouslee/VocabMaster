-- Only RPCs are exposed. Publishers are provisioned by a database administrator.
create schema grammar;
revoke all on schema grammar from public, anon, authenticated;
grant usage on schema grammar to authenticated;

create table grammar.publishers (
  user_id uuid primary key references auth.users on delete cascade
);
create table grammar.topics (code text primary key);
insert into grammar.topics select prefix || '0' || n
from unnest(array['S','N','T','V','M','C','H','A']) prefix cross join generate_series(1,6) n;

create table grammar.sets (
  id uuid primary key, owner_id uuid not null references auth.users on delete cascade,
  title text not null check(length(trim(title)) between 1 and 150),
  source text not null, created_at timestamptz not null default now(),
  status text not null default 'draft' check(status in ('draft','published','archived')),
  published_at timestamptz, unique (owner_id,id)
);
create index grammar_visible on grammar.sets(status,published_at);
create table grammar.items (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null references auth.users on delete cascade,
  external_id text not null check(length(trim(external_id)) between 1 and 150),
  unique(owner_id,external_id), unique(owner_id,id)
);
-- One immutable revision per item in a release. A later release supersedes
-- the earlier revision in every live set, without changing open sessions.
create table grammar.versions (
  id uuid primary key default gen_random_uuid(), owner_id uuid not null,
  set_id uuid not null, item_id uuid not null, base_id uuid,
  topic text not null references grammar.topics, body jsonb not null,
  unique(set_id,item_id), unique(item_id,id),
  foreign key (owner_id,set_id) references grammar.sets(owner_id,id) on delete cascade,
  foreign key (owner_id,item_id) references grammar.items(owner_id,id) on delete cascade
);
create index grammar_topic on grammar.versions(topic);
create table grammar.plans (
  user_id uuid primary key references auth.users on delete cascade,
  subject text not null default 'vocabulary' check(subject in ('vocabulary','grammar','both')),
  goal int not null default 5 check(goal in (0,5,10,20)), readings text[] not null default '{}'
);
create table grammar.sessions (
  user_id uuid not null references auth.users on delete cascade, id uuid not null,
  mode text not null check(mode in ('scheduled','quick')), versions uuid[] not null,
  orders jsonb not null, hints jsonb not null default '{}', answers jsonb not null default '[]',
  created_at timestamptz not null default now(), finished_at timestamptz, primary key(user_id,id)
);
create unique index grammar_active on grammar.sessions(user_id) where finished_at is null;
create table grammar.results (
  user_id uuid not null, session_id uuid not null, item_id uuid not null, version_id uuid not null,
  day date not null, submitted_at timestamptz not null default now(),
  correct boolean not null, hinted boolean not null, response text not null, flagged boolean not null default false,
  primary key(user_id,session_id,item_id),
  foreign key(user_id,session_id) references grammar.sessions on delete cascade,
  foreign key(item_id,version_id) references grammar.versions(item_id,id) on delete cascade
);
create index grammar_history on grammar.results(user_id,day,item_id,submitted_at);
create index grammar_first_seen on grammar.results(user_id,item_id,day);
create index grammar_used on grammar.results(version_id);
create table grammar.progress (
  user_id uuid not null references auth.users on delete cascade, item_id uuid not null, version_id uuid not null,
  step int not null default 0, due date, mistake date, resolved date, last_seen date not null,
  primary key(user_id,item_id),
  foreign key(item_id,version_id) references grammar.versions(item_id,id) on delete cascade
);
create index grammar_due on grammar.progress(user_id,due);
create table grammar.exports (
  user_id uuid not null references auth.users on delete cascade, digest bytea not null,
  primary key(user_id,digest)
);

do $$
declare t text;
begin
  foreach t in array array['publishers','topics','sets','items','versions','plans','sessions','results','progress','exports'] loop
    execute format('alter table grammar.%I enable row level security',t);
    execute format('revoke all on grammar.%I from public,anon,authenticated',t);
  end loop;
end $$;
-- Read-only access for the invoker aggregates.
create policy own_results on grammar.results for select to authenticated using ((select auth.uid())=user_id);
grant select on grammar.results to authenticated;

create view grammar.live as
select distinct on (v.item_id) v.*, i.external_id
from grammar.versions v join grammar.sets s on s.id=v.set_id join grammar.items i on i.id=v.item_id
where s.status='published'
order by v.item_id,s.published_at desc,s.id;

create function grammar.clean(t text) returns text language sql immutable set search_path=''
as $$ select btrim(regexp_replace(translate(normalize(t),'’‘',''''''), '[[:space:]]+', ' ', 'g')) $$;

create function grammar.matches(q jsonb, response text) returns boolean language sql immutable set search_path=''
as $$
  select exists (
    select from jsonb_array_elements_text((q->'alternatives') || jsonb_build_array(q->>'answer')) a
    where case when q->>'type'='gap' then lower(grammar.clean(a))=lower(grammar.clean(response))
      else grammar.clean(a)=grammar.clean(response) end
  )
$$;

create function grammar.validate(q jsonb) returns void language plpgsql set search_path=''
as $$
declare k text:=q->>'type'; opts jsonb:=q->'options'; n int:=jsonb_array_length(opts);
begin
  if (q ?& array['type','topic','prompt','answer','options','alternatives','explanation','externalId']) is not true
    or k not in ('mcq','gap','correct','rewrite') or jsonb_typeof(opts)<>'array'
    or jsonb_typeof(q->'alternatives')<>'array'
    or exists(select from jsonb_each(q) where key not in ('options','alternatives') and jsonb_typeof(value)<>'string')
    or grammar.clean(q->>'prompt')='' or grammar.clean(q->>'answer')=''
    or exists(select from jsonb_array_elements(opts || (q->'alternatives')) v where jsonb_typeof(v)<>'string' or grammar.clean(v#>>'{}')='')
    or (k='gap' and (regexp_count(q->>'prompt','___')<>1 or (q->>'prompt') like '%\_\_\_\_%'))
    or (k='mcq' and (n not between 2 and 4 or jsonb_array_length(q->'alternatives')<>0
      or length(q->>'answer')<>1 or strpos(left('ABCD',n),q->>'answer')=0
      or n<>(select count(distinct lower(grammar.clean(x))) from jsonb_array_elements_text(opts) x)))
    or (k<>'mcq' and n<>0)
  then raise exception 'Invalid exercise. Check the prompt, answer and choices.'; end if;
end $$;

create function grammar.manage(u uuid, op text, p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare sid uuid:=(p->>'id')::uuid; q jsonb; item uuid; prior uuid; s grammar.sets; old_body jsonb;
begin
  if not exists(select from grammar.publishers where user_id=u) then raise exception 'Publisher access required.'; end if;
  if op='import' then
    if exists(select from grammar.sets where owner_id=u and id=sid) then return to_jsonb(sid); end if;
    if coalesce(jsonb_array_length(p->'rows'),0) not between 1 and 1000 or octet_length(p::text)>10485760
      then raise exception 'Expected 1–1000 exercises.'; end if;
    insert into grammar.sets(id,owner_id,title,source) values(sid,u,p->>'title',p->>'source');
    for q in select * from jsonb_array_elements(p->'rows') loop
      perform grammar.validate(q-'base'-'replace');
      insert into grammar.items(owner_id,external_id) values(u,q->>'externalId') on conflict do nothing;
      select id into strict item from grammar.items where owner_id=u and external_id=q->>'externalId';
      select v.id,v.body into prior,old_body from grammar.versions v join grammar.sets rel on rel.id=v.set_id
      where v.item_id=item and rel.status='published' order by rel.published_at desc,rel.id limit 1;
      if prior is distinct from (q->>'base')::uuid then raise exception 'The published version changed. Preview the file again.'; end if;
      if old_body is not null and old_body<>(q-'base'-'replace') and (q->>'replace')::boolean is not true
        then raise exception 'Confirm replacement before updating an exercise.'; end if;
      insert into grammar.versions(owner_id,set_id,item_id,base_id,topic,body)
        values(u,sid,item,prior,q->>'topic',q-'base'-'replace');
    end loop;
  else
    select * into strict s from grammar.sets where id=sid and owner_id=u for update;
    if op='publish' and s.status='draft' then
      if exists(select from grammar.versions v left join grammar.live l using(item_id)
        where v.set_id=sid and v.base_id is distinct from l.id) then raise exception 'A newer release exists. Import this draft again.'; end if;
      update grammar.sets set status='published', published_at=clock_timestamp() where id=sid;
    elsif op='archive' and s.status<>'archived' then
      update grammar.sets set status='archived' where id=sid;
      -- Keep any pinned or studied revision. No later release can be overwritten.
      delete from grammar.versions v where v.set_id=sid and v.base_id is null
        and not exists(select from grammar.sessions where v.id=any(versions))
        and not exists(select from grammar.versions other where other.item_id=v.item_id and other.set_id<>sid)
        and not exists(select from grammar.results r where r.version_id=v.id);
      delete from grammar.items i where owner_id=u and not exists(select from grammar.versions where item_id=i.id);
    elsif not ((op='archive' and s.status='archived') or (op='publish' and s.status='published')) then
      raise exception 'Invalid release state.';
    end if;
  end if;
  return to_jsonb(sid);
end $$;

create function grammar.catalog(u uuid, today date, admin boolean) returns jsonb language sql stable set search_path=''
as $$
  with membership as (
    select item_id,jsonb_agg(v.set_id) as sets from grammar.versions v join grammar.sets s on s.id=v.set_id
    where s.status='published' group by item_id
  ), firsts as (
    select distinct on (r.item_id,day) r.item_id,r.day,r.correct and not r.hinted as independent, v.topic,
      not exists(select from grammar.results prev where prev.user_id=u and prev.item_id=r.item_id and prev.day<r.day) as unseen,
      exists(select from grammar.results prev join grammar.versions pv on pv.id=prev.version_id
        where prev.user_id=u and pv.topic=v.topic and prev.day<=r.day-7) as after_week
    from grammar.results r join grammar.versions v on v.id=r.version_id
    where r.user_id=u and day between today-29 and today order by r.item_id,day,submitted_at
  )
  select jsonb_build_object(
    'user',u,'today',today,'publisher',admin,
    'plan',coalesce((select to_jsonb(p)-'user_id' from grammar.plans p where user_id=u),
      '{"subject":"vocabulary","goal":5,"readings":[]}'::jsonb),
    'sets',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'title',s.title) order by published_at desc)
      from grammar.sets s where status='published'),'[]'),
    'items',coalesce((select jsonb_agg(jsonb_build_object(
        'id',l.item_id,'version',l.id,'sets',m.sets,'topic',l.topic,'type',l.body->>'type','prompt',l.body->>'prompt',
        'flagged',exists(select from grammar.results r where r.user_id=u and r.version_id=l.id and r.flagged),
        'last',p.last_seen,'mistake',p.mistake,'resolved',p.resolved,
        'due',case when p.version_id is not null and (old.body-'explanation')<>(l.body-'explanation') then today else p.due end
      ) order by l.topic,l.item_id)
      from grammar.live l join membership m using(item_id)
      left join grammar.progress p on p.user_id=u and p.item_id=l.item_id
      left join grammar.versions old on old.id=p.version_id),'[]'),
    'history',coalesce((select jsonb_agg(to_jsonb(f) order by day) from firsts f),'[]'),
    'todayCount',(select count(*) from firsts where day=today),
    'active',(select jsonb_build_object('id',id,'count',cardinality(versions),'answered',jsonb_array_length(answers))
      from grammar.sessions where user_id=u and finished_at is null)
  )
$$;

create function grammar.editor(u uuid) returns jsonb language sql stable set search_path=''
as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'status',s.status,'rows',
   (select jsonb_agg(v.body || jsonb_build_object('version',v.id,'base',v.base_id,'live',l.id,'previous',prev.body))
    from grammar.versions v left join grammar.live l on l.item_id=v.item_id
    left join grammar.versions prev on prev.id=v.base_id where v.set_id=s.id)
 ) order by s.created_at desc),'[]')
 from grammar.sets s where owner_id=u and status<>'archived' and exists(select from grammar.publishers where user_id=u)
$$;

-- Recompute from pinned revisions. Only graded rows enter progress and reward queries.
create function grammar.finish(s grammar.sessions,today date) returns jsonb language plpgsql set search_path=''
as $$
declare a jsonb; v grammar.versions; pr grammar.progress; ok boolean; hint boolean; i int:=0;
  report jsonb:='[]'; u uuid:=s.user_id; fresh boolean:=s.finished_at is null;
begin
  if jsonb_array_length(s.answers)<>cardinality(s.versions) then raise exception 'Finish answering first.'; end if;
  for a in select * from jsonb_array_elements(s.answers) loop
    i:=i+1;
    select * into strict v from grammar.versions where id=s.versions[i];
    ok:=grammar.matches(v.body,a->>'response');
    hint:=s.hints ? v.id::text;
    report:=report || jsonb_build_array(v.body || a || jsonb_build_object('correct',ok,'hinted',hint,'version',v.id));
    if not fresh or (a->>'excluded')::boolean then continue; end if;
    insert into grammar.results(user_id,session_id,item_id,version_id,day,correct,hinted,response)
      values(u,s.id,v.item_id,v.id,today,ok,hint,a->>'response');
    select * into pr from grammar.progress where user_id=u and item_id=v.item_id;
    if not found or exists(select from grammar.versions where id=pr.version_id and body-'explanation'<>v.body-'explanation') then
      pr.step:=0;
      pr.due:=case when pr.version_id is not null then today end;
    end if;
    if not ok then pr.mistake:=today;
    elsif not hint and pr.mistake<today then pr.mistake:=null; pr.resolved:=today; end if;
    if s.mode='scheduled' then
      if not ok then pr.step:=0; pr.due:=today+1;
      elsif hint then pr.due:=today+1;
      elsif pr.due is null or pr.due<=today then
        pr.step:=least(5,pr.step+1);
        pr.due:=today+(array[1,3,7,14,30])[pr.step];
      end if;
    end if;
    insert into grammar.progress values(u,v.item_id,v.id,pr.step,pr.due,pr.mistake,pr.resolved,today)
      on conflict(user_id,item_id) do update set version_id=v.id,step=pr.step,due=pr.due,
        mistake=pr.mistake,resolved=pr.resolved,last_seen=today;
  end loop;
  if fresh then
    if exists(select from grammar.results where user_id=u and session_id=s.id) then
      update grammar.sessions set finished_at=now() where user_id=u and id=s.id;
    else
      delete from grammar.sessions where user_id=u and id=s.id;
    end if;
  end if;
  return report;
end $$;

create function grammar.practice(u uuid, op text, p jsonb, today date) returns jsonb language plpgsql set search_path=''
as $$
declare s grammar.sessions; sid uuid:=(p->>'id')::uuid; i int; v grammar.versions; a jsonb; feedback jsonb;
begin
  if op='begin' and not exists(select from grammar.sessions where user_id=u and id=sid) then
    if coalesce(jsonb_array_length(p->'versions'),0) not between 1 and 10000 then raise exception 'Choose at least one question.'; end if;
    select array_agg(l.id order by x.pos),jsonb_agg(
      coalesce((select jsonb_agg(chr(64+n) order by random()) from generate_series(1,jsonb_array_length(l.body->'options')) n),'[]')
      order by x.pos) into s.versions,s.orders
    from jsonb_array_elements_text(p->'versions') with ordinality x(id,pos) join grammar.live l on l.id=x.id::uuid;
    if (select count(distinct val) from unnest(s.versions) val)<>jsonb_array_length(p->'versions') then
      raise exception 'This set changed. Refresh and try again.'; end if;
    insert into grammar.sessions(user_id,id,mode,versions,orders) values(u,sid,p->>'mode',s.versions,s.orders);
  end if;
  select * into s from grammar.sessions where user_id=u and id=sid for update;
  if not found then raise exception 'Session unavailable. Refresh to check your progress.'; end if;
  if op='finish' then return grammar.finish(s,today); end if;
  if s.finished_at is not null then raise exception 'Session already completed.'; end if;
  if op='discard' then delete from grammar.sessions where user_id=u and id=sid; return 'true'; end if;
  i:=jsonb_array_length(s.answers);
  if op in ('answer','hint') then
    if i is distinct from (p->>'index')::int or i>=cardinality(s.versions) then raise exception 'Session changed. Resume to sync this tab.'; end if;
    select * into strict v from grammar.versions where id=s.versions[i+1];
    if op='hint' then
      update grammar.sessions set hints=jsonb_build_object(v.id::text,now()) || hints where user_id=u and id=sid;
      return 'true';
    end if;
    if jsonb_typeof(p->'response') is distinct from 'string' or length(p->>'response')>10000 then raise exception 'Invalid response.'; end if;
    a:=jsonb_build_object('response',p->>'response','excluded',coalesce((p->>'excluded')::boolean,false));
    update grammar.sessions set answers=answers || jsonb_build_array(a) where user_id=u and id=sid;
    if s.mode='quick' then return a; end if;
    return a || v.body || jsonb_build_object('hinted',s.hints ? v.id::text,'correct',grammar.matches(v.body,p->>'response'));
  end if;
  if op not in ('begin','resume') then raise exception 'Unknown action.'; end if;
  if i>0 and s.mode='scheduled' and (i=cardinality(s.versions) or not (s.hints ? s.versions[i+1]::text)) then
    select * into v from grammar.versions where id=s.versions[i];
    feedback:=v.body || (s.answers->(i-1)) || jsonb_build_object('hinted',s.hints ? v.id::text,
      'correct',grammar.matches(v.body,s.answers->(i-1)->>'response'));
  end if;
  return jsonb_build_object('id',s.id,'mode',s.mode,'index',i,'feedback',feedback,
    'questions',(select jsonb_agg((q.body-'answer'-'alternatives'-'explanation'-'externalId') ||
      jsonb_build_object('order',s.orders->(x.pos::int-1),'hinted',s.hints ? q.id::text) order by x.pos)
      from unnest(s.versions) with ordinality x(id,pos) join grammar.versions q on q.id=x.id));
end $$;


-- A backup may only reinsert the account's own server-verified history.
-- Publishing permissions and shared content remain under publisher control.
create function grammar.backup(u uuid,op text,p jsonb) returns jsonb language plpgsql set search_path=''
as $$
declare b jsonb:=p->'backup'; preview jsonb;
begin
  if op='export' then
    select jsonb_build_object('owner',u,'plan',(select to_jsonb(a) from grammar.plans a where user_id=u),
      'sets',grammar.editor(u),
      'versions',coalesce((select jsonb_agg(to_jsonb(v)) from grammar.versions v where exists(
        select from grammar.results r where r.user_id=u and r.version_id=v.id)),'[]'),
      'progress',coalesce((select jsonb_agg(to_jsonb(a)) from grammar.progress a where user_id=u),'[]'),
      'sessions',coalesce((select jsonb_agg(to_jsonb(a)) from grammar.sessions a where user_id=u and finished_at is not null),'[]'),
      'results',coalesce((select jsonb_agg(to_jsonb(a)) from grammar.results a where user_id=u),'[]')
    ) into b;
    insert into grammar.exports values(u,sha256(convert_to(b::text,'UTF8'))) on conflict do nothing;
    return b;
  end if;
  if not exists(select from grammar.exports where user_id=u and digest=sha256(convert_to(b::text,'UTF8'))) then
    raise exception 'Use an unmodified backup from this account.'; end if;
  select jsonb_build_object('new',count(*) filter(where r.item_id is null and v.id is not null),
    'duplicates',count(r.item_id),'conflicts',count(*) filter(where v.id is null))
    into preview from jsonb_populate_recordset(null::grammar.results,b->'results') a
      left join grammar.results r using(user_id,session_id,item_id)
      left join grammar.versions v on v.id=a.version_id;
  if op='restore' and (preview->>'conflicts')::int=0 then
    insert into grammar.sessions select * from jsonb_populate_recordset(null::grammar.sessions,b->'sessions') on conflict do nothing;
    insert into grammar.results select * from jsonb_populate_recordset(null::grammar.results,b->'results') on conflict do nothing;
    insert into grammar.progress select * from jsonb_populate_recordset(null::grammar.progress,b->'progress') on conflict do nothing;
    if jsonb_typeof(b->'plan')='object' then
      insert into grammar.plans select * from jsonb_populate_record(null::grammar.plans,b->'plan') on conflict do nothing;
    end if;
  end if;
  return preview;
end $$;

create function grammar.request(op text,p jsonb,tz text) returns jsonb language plpgsql security definer set search_path=''
as $$
declare u uuid:=auth.uid(); today date:=(now() at time zone tz)::date;
begin
  if u is null then raise exception 'Sign in first.'; end if;
  if op='home' then
    return jsonb_build_object(
      'plan',coalesce((select to_jsonb(a)-'user_id' from grammar.plans a where user_id=u),
        '{"subject":"vocabulary","goal":5,"readings":[]}'::jsonb),
      'hasSession',exists(select from grammar.sessions where user_id=u and finished_at is null),
      'count',(select count(*) from grammar.live),
      'due',(select count(*) from grammar.live l join grammar.progress a on a.item_id=l.item_id
        join grammar.versions v on v.id=a.version_id where a.user_id=u and (a.due<=today or l.body-'explanation'<>v.body-'explanation')),
      'completed',(select count(distinct item_id) from grammar.results where user_id=u and day=today),
      'credits',(select count(distinct item_id) from grammar.results where user_id=u and day=today and correct and not hinted),
      'resolved',(select count(*) from grammar.progress where user_id=u and resolved is not null),
      'transfer',(select count(distinct v.topic) from grammar.results r join grammar.versions v on v.id=r.version_id
        where r.user_id=u and r.correct and not r.hinted
        and not exists(select from grammar.results prev where prev.user_id=u and prev.item_id=r.item_id and prev.submitted_at<r.submitted_at)
        and exists(select from grammar.results prev join grammar.versions pv on pv.id=prev.version_id
          where prev.user_id=u and pv.topic=v.topic and prev.day<r.day))
    );
  end if;
  if op='catalog' then return grammar.catalog(u,today,exists(select from grammar.publishers where user_id=u)); end if;
  if op='editor' then return grammar.editor(u); end if;
  perform pg_advisory_xact_lock(hashtextextended(u::text,0));
  if op in ('import','publish','archive') then return grammar.manage(u,op,p); end if;
  if op in ('export','preview','restore') then return grammar.backup(u,op,p); end if;
  if op='plan' then
    insert into grammar.plans(user_id,subject,goal) values(u,p->>'subject',(p->>'goal')::int)
      on conflict(user_id) do update set subject=excluded.subject,goal=excluded.goal;
  elsif op='read' then
    if not exists(select from grammar.topics where code=p->>'topic') then raise exception 'Unknown topic.'; end if;
    insert into grammar.plans(user_id,readings) values(u,array[p->>'topic'])
      on conflict(user_id) do update set readings=array_append(array_remove(grammar.plans.readings,p->>'topic'),p->>'topic');
  elsif op='flag' then
    update grammar.results set flagged=true where user_id=u and session_id=(p->>'id')::uuid and version_id=(p->>'version')::uuid;
  else return grammar.practice(u,op,p,today);
  end if;
  return 'true';
end $$;
revoke all on grammar.live from public,anon,authenticated;
revoke all on all functions in schema grammar from public, anon, authenticated;
grant execute on function grammar.request(text,jsonb,text) to authenticated;
create function public.grammar_request(op text,p jsonb,tz text) returns jsonb language sql security invoker set search_path=''
as $$ select grammar.request(op,p,tz) $$;
revoke all on function public.grammar_request(text,jsonb,text) from public,anon;
grant execute on function public.grammar_request(text,jsonb,text) to authenticated;


-- A single row per request, independent of the length of the learner's history.
-- Local days are defined by the browser's IANA time zone.
create function public.activity_summary_v2(p_timezone text)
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
    union all
    select distinct day, 0 from grammar.results where user_id=(select auth.uid())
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

revoke all on function public.activity_summary_v2(text) from public, anon;
grant execute on function public.activity_summary_v2(text) to authenticated;

-- Count each vocabulary entry once per local day, across both activities.
-- Quiz-generated review logs and flashcard relearning steps never earn extra credit.
create function public.learning_rewards_v2(p_timezone text, p_goal integer)
returns table (total_credits integer, today_credits integer, best_quiz_day integer, active_days integer, challenge_ids uuid[], grammar_total int, grammar_today int)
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
  ), independent as (
    select distinct day,item_id from grammar.results where user_id=(select auth.uid()) and correct and not hinted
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
  select t.total, t.today_count, t.best, (select count(*)::int from (select day from daily union select day from independent) days), array(
    select v.id from public.vocabularies v
    where v.user_id = (select auth.uid()) and v.suspended_at is null
      and not exists (select from earned e where e.word_id = v.id::text and e.day = (select today from calendar))
    order by (v.status <> 'new' and v.next_review_at <= now()) desc, v.next_review_at, v.id
    limit greatest(0, least(p_goal, 20) - t.today_count)
  ), (select count(*)::int from independent),
    (select count(*)::int from independent where day=(select today from calendar)) from totals t;
$$;

revoke all on function public.learning_rewards_v2(text, integer) from public, anon;
grant execute on function public.learning_rewards_v2(text, integer) to authenticated;
