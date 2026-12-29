-- Read-only pilot report for an operator. No prompts, account IDs or answers in the output.
-- For shared assignments measure conversion per published set, not per importing learner.
with bounds as (
  select now()-interval '14 days' as since
), releases as (
  select id,published_at from grammar.sets where published_at>=(select since from bounds)
), finished_sets as (
  select distinct s.id from releases s
  join grammar.versions v on v.set_id=s.id
  join grammar.results r on r.item_id=v.item_id and r.submitted_at>=s.published_at and r.user_id<>v.owner_id
), first_seen as (
  select distinct on (r.user_id,r.item_id)
    r.user_id,r.item_id,r.day,r.correct and not r.hinted as independent,v.topic,r.submitted_at
  from grammar.results r join grammar.versions v on v.id=r.version_id
  order by r.user_id,r.item_id,r.submitted_at,r.session_id
), transfer as (
  select * from first_seen f where f.submitted_at>=(select since from bounds) and exists(
    select from first_seen old where old.user_id=f.user_id and old.topic=f.topic and old.day<=f.day-7
  )
), due_events as (
  select distinct r.user_id,r.item_id,r.day from grammar.results r
  join grammar.sessions s on s.user_id=r.user_id and s.id=r.session_id
  where s.mode='scheduled' and not r.correct and r.day<current_date-1
    and r.submitted_at>=(select since from bounds)
), measures as (
  select 'Published sets with a learner answer' as metric,count(f.id) as successes,count(*) as sample
  from releases s left join finished_sets f using(id)
  union all
  select 'Independent first answer in a new context after 7+ days',count(*) filter(where independent),count(*) from transfer
  union all
  select 'Return on day after a scheduled miss', count(*) filter(where exists(
    select from grammar.results r where r.user_id=d.user_id and r.item_id=d.item_id and r.day=d.day+1
  )),count(*) from due_events d
  union all
  select 'Flagged · '||(v.body->>'type'),count(*) filter(where flagged),count(*)
  from grammar.results r join grammar.versions v on v.id=r.version_id
  where submitted_at>=(select since from bounds) group by v.body->>'type'
)
select metric,successes,sample,round(100.0*successes/nullif(sample,0),1) as percent from measures;
