-- OAuth clients use the checked commands for recovery. Direct table access
-- must also hide tasks whose parent was moved to Trash.
create policy agent_visible_categories on public.categories as restrictive for all to authenticated
  using ((select auth.jwt()->>'client_id') is null or deleted_at is null);
create policy agent_visible_tasks on public.tasks as restrictive for all to authenticated
  using ((select auth.jwt()->>'client_id') is null or
    (deleted_at is null and (category_id is null or exists (
      select 1 from public.categories c where c.id=tasks.category_id
        and c.user_id=tasks.user_id and c.deleted_at is null))));

create or replace function private.flowtime_access(client uuid, approve boolean default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare u uuid:=private.flowtime_actor(false); result jsonb;
begin
  if auth.jwt()->>'client_id' is not null or auth.jwt()->>'is_anonymous'='true' then
    raise exception using errcode='42501',message='Only your signed-in Flowtime browser can change agent permissions.';
  end if;
  if approve=false then
    delete from private.flowtime_agent_access where user_id=u and client_id=client;
  elsif approve=true then
    if not exists(select 1 from private.flowtime_agent_clients where client_id=client) then raise exception using errcode='42501',message='Untrusted client.'; end if;
    insert into private.flowtime_agent_access(user_id,client_id,approved_at) values(u,client,now())
      on conflict(user_id,client_id) do update set version=2,approved_at=excluded.approved_at;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('client_id',c.client_id,'approved',a.approved_at is not null,'version',2)),'[]') into result
    from private.flowtime_agent_clients c left join private.flowtime_agent_access a on a.client_id=c.client_id and a.user_id=u;
  return jsonb_build_object('items',result);
end $$;

create or replace function private.flowtime_changed() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- A cascading account delete has already removed the revision's owner.
  if tg_op='DELETE' and not exists(select 1 from auth.users where id=old.user_id) then return null; end if;
  insert into private.flowtime_revisions(user_id,dataset,revision)
    values(coalesce(new.user_id,old.user_id),tg_table_name,1)
    on conflict(user_id,dataset) do update set revision=private.flowtime_revisions.revision+1;
  return null;
end $$;

-- Allow command-owned permanent deletes while retaining legacy recoverable deletion.
create or replace function private.flowtime_legacy_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('flowtime.command',true)='on' then
    if tg_op='DELETE' then return old; end if;
    return new;
  end if;
  if tg_op='DELETE' then
    if not exists(select 1 from auth.users where id=old.user_id) then return old; end if;
    if tg_table_name='tasks' then
      update public.tasks set deleted_at=coalesce(deleted_at,now()) where id=old.id;
    else
      update public.categories set deleted_at=coalesce(deleted_at,now()) where id=old.id;
    end if;
    return null;
  end if;
  if tg_table_name='active_timers' and to_jsonb(old)->'state'->>'protocolVersion'='2' then
    raise exception using errcode='55000',message='Update required: reload Flowtime before controlling this timer.';
  end if;
  if tg_table_name='sessions' and (to_jsonb(new)->>'run_id' is not null or exists(
    select 1 from public.active_timers t where t.user_id=(to_jsonb(new)->>'user_id')::uuid and t.state->>'protocolVersion'='2'
      and t.state->>'sessionId'=to_jsonb(new)->>'id')) then
    raise exception using errcode='55000',message='Update required: use timer commands to save this session.';
  end if;
  return new;
end $$;

-- Retain request IDs as tombstones. Replaying an old batch must never
-- resurrect deleted data or return an earlier copy of a deleted record.
create function private.flowtime_redact_receipts(owner_id uuid) returns void
language sql set search_path = '' as $$
  update private.flowtime_commands r set input='null'::jsonb, result='null'::jsonb
  where r.user_id=owner_id and r.result <> 'null'::jsonb and (
    exists (
      select 1 from jsonb_array_elements(r.result->'items') i
      where (r.operation in ('tasks','legacy_tasks') and not exists (
        select 1 from public.tasks t where t.user_id=owner_id and t.id=(i->>'id')::uuid))
      or (r.operation='categories' and not exists (
        select 1 from public.categories c where c.user_id=owner_id and c.id=(i->>'id')::uuid))
      or (r.operation in ('sessions','recover_sessions') and not exists (
        select 1 from public.sessions s where s.user_id=owner_id and s.id=(i->>'id')::uuid))
    ) or (r.operation='timer' and r.result->'state'->>'selectedTaskId' is not null and not exists (
      select 1 from public.tasks t where t.user_id=owner_id and t.id::text=r.result->'state'->>'selectedTaskId'))
  );
$$;
revoke all on function private.flowtime_redact_receipts(uuid) from public,anon,authenticated;
select private.flowtime_redact_receipts(user_id)
from (select distinct user_id from private.flowtime_commands where operation='empty_trash') prior;

-- A day contributes to streaks only if it receives positive rounded recorded work.
create or replace function private.flowtime_summary(u uuid, input jsonb) returns jsonb
language plpgsql stable set search_path = '' as $$
#variable_conflict use_variable
declare zone text; a timestamptz; b timestamptz; anchor date; period text:=input->>'period';
  off integer:=coalesce((input->>'offset')::integer,0); lim integer:=coalesce((input->>'limit')::integer,100); result jsonb;
begin
  zone:=coalesce(input->>'timezone',(select timezone from public.user_settings where user_id=u),'UTC');
  if not exists(select 1 from pg_catalog.pg_timezone_names where name=zone) then raise exception using errcode='22023',message='Invalid timezone.'; end if;
  if period is not null then
    anchor:=coalesce((input->>'anchor')::date,(now() at time zone zone)::date);
    if period='day' then a:=anchor::timestamp at time zone zone; b:=(anchor+1)::timestamp at time zone zone;
    elsif period='week' then anchor:=anchor-extract(dow from anchor)::integer; a:=anchor::timestamp at time zone zone; b:=(anchor+7)::timestamp at time zone zone;
    elsif period='month' then a:=date_trunc('month',anchor::timestamp) at time zone zone; b:=(date_trunc('month',anchor::timestamp)+interval '1 month') at time zone zone;
    elsif period='year' then a:=date_trunc('year',anchor::timestamp) at time zone zone; b:=(date_trunc('year',anchor::timestamp)+interval '1 year') at time zone zone;
    else raise exception using errcode='22023',message='Invalid calendar period.'; end if;
  else
    select coalesce((input->>'from')::timestamptz,min(started_at),now()),coalesce((input->>'to')::timestamptz,max(ended_at),now()+interval '1 second') into a,b
      from public.sessions where user_id=u and deleted_at is null;
    -- A one-sided filter beyond the available history is an empty window.
    if b<=a and input->>'to' is null then b:=a+interval '1 microsecond';
    elsif b<=a and input->>'from' is null then a:=b-interval '1 microsecond'; end if;
  end if;
  if b<=a then raise exception using errcode='22023',message='Use an increasing date range.'; end if;
  with selected as (
    select s.started_at,s.ended_at,s.work_seconds,
      case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.task_id_snapshot else t.id end as task_id_snapshot,
      case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.task_name_snapshot else t.name end as task_name_snapshot,
      case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.task_color_snapshot else t.color end as task_color_snapshot,
      case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.category_id_snapshot else c.id end as category_id_snapshot,
      case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.category_name_snapshot else c.name end as category_name_snapshot,
      case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.category_color_snapshot else c.color end as category_color_snapshot,
      greatest(s.started_at,a) as lo,least(s.ended_at,b) as hi,
      case when s.ended_at>s.started_at then greatest(0,
        round(s.work_seconds::numeric*extract(epoch from least(s.ended_at,b)-s.started_at)/extract(epoch from s.ended_at-s.started_at))-
        round(s.work_seconds::numeric*extract(epoch from greatest(s.started_at,a)-s.started_at)/extract(epoch from s.ended_at-s.started_at)))::integer
        else s.work_seconds end as seconds
    from public.sessions s
    left join public.tasks t on t.id=s.task_id and t.user_id=u and t.deleted_at is null
      and not exists(select 1 from public.categories parent where parent.id=t.category_id and parent.user_id=u and parent.deleted_at is not null)
    left join public.categories c on c.id=t.category_id and c.user_id=u
    where s.user_id=u and s.deleted_at is null and s.started_at<b and s.ended_at>a
  ), task_groups as (
    select task_id_snapshot as task_id,task_name_snapshot as task_name,coalesce(category_color_snapshot,task_color_snapshot) as color,
      category_id_snapshot as category_id,category_name_snapshot as category_name,sum(seconds) as work_seconds,count(*) as session_count
    from selected group by 1,2,3,4,5
  ), category_groups as (
    select category_id_snapshot as category_id,category_name_snapshot as category_name,coalesce(category_color_snapshot,task_color_snapshot) as color,
      sum(seconds) as work_seconds,count(*) as session_count from selected group by 1,2,3
  ), day_slices as (
    select d::date as day,category_id_snapshot as category_id,category_name_snapshot as category_name,
      coalesce(category_color_snapshot,task_color_snapshot) as color,
      greatest(0,round(s.work_seconds::numeric*extract(epoch from least(s.hi,(d+interval '1 day') at time zone zone)-s.started_at)/extract(epoch from s.ended_at-s.started_at))-
      round(s.work_seconds::numeric*extract(epoch from greatest(s.lo,d at time zone zone)-s.started_at)/extract(epoch from s.ended_at-s.started_at)))::integer as seconds
    from selected s cross join lateral generate_series((s.lo at time zone zone)::date::timestamp,
      ((s.hi-interval '1 microsecond') at time zone zone)::date::timestamp,interval '1 day') d where s.ended_at>s.started_at
  ), day_categories as (
    select day,category_id,category_name,color,sum(seconds) as seconds from day_slices group by 1,2,3,4
  ), days as (
    select day as date,sum(seconds) as work_seconds,jsonb_agg(jsonb_build_object('category_id',category_id,
      'category_name',category_name,'color',color,'work_seconds',seconds) order by seconds desc,category_id) as by_category
      from day_categories group by day
  ), hour_slices as (
    select to_char(h at time zone zone,'YYYY-MM-DD"T"HH24') as hour,
      category_id_snapshot as category_id,category_name_snapshot as category_name,coalesce(category_color_snapshot,task_color_snapshot) as color,
      greatest(0,round(s.work_seconds::numeric*extract(epoch from least(s.hi,h+interval '1 hour')-s.started_at)/extract(epoch from s.ended_at-s.started_at))-
      round(s.work_seconds::numeric*extract(epoch from greatest(s.lo,h)-s.started_at)/extract(epoch from s.ended_at-s.started_at)))::integer as seconds
    from selected s cross join lateral generate_series(date_trunc('hour',s.lo,zone),s.hi-interval '1 microsecond',interval '1 hour') h
    where s.ended_at>s.started_at and period='day'
  ), hour_categories as (
    select hour,category_id,category_name,color,sum(seconds) as seconds from hour_slices group by 1,2,3,4
  ), hours as (
    select hour as date,sum(seconds) as work_seconds,jsonb_agg(jsonb_build_object('category_id',category_id,'category_name',category_name,'color',color,'work_seconds',seconds) order by seconds desc,category_id) as by_category from hour_categories group by hour
  ), all_days as (
    select distinct d::date as day from public.sessions s cross join lateral generate_series(
      (s.started_at at time zone zone)::date::timestamp,
      ((s.ended_at-interval '1 microsecond') at time zone zone)::date::timestamp,interval '1 day') d
      where s.user_id=u and s.deleted_at is null and s.work_seconds>0 and s.ended_at>s.started_at
      and round(s.work_seconds::numeric*extract(epoch from least(s.ended_at,(d+interval '1 day') at time zone zone)-s.started_at)/nullif(extract(epoch from s.ended_at-s.started_at),0))
        -round(s.work_seconds::numeric*extract(epoch from greatest(s.started_at,d at time zone zone)-s.started_at)/nullif(extract(epoch from s.ended_at-s.started_at),0))>0
  ), numbered as (select day,day-(row_number() over(order by day))::integer as island from all_days),
  streaks as (select min(day) as first,max(day) as last,count(*) as length from numbered group by island)
  select jsonb_build_object('from',a,'to',b,'timezone',zone,'work_seconds',coalesce((select sum(seconds) from selected),0),
    'session_count',(select count(*) from selected),'excludes_unsaved_work',true,
    'current_streak',coalesce((select length from streaks where last=(now() at time zone zone)::date),0),
    'longest_streak',coalesce((select max(length) from streaks),0),
    'by_task_snapshot',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from task_groups order by work_seconds desc,task_id,task_name,category_id,category_name,color limit lim offset off) x),'[]'),
    'by_category_snapshot',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from category_groups order by work_seconds desc,category_id,category_name,color limit lim offset off) x),'[]'),
    'by_hour',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from hours order by date) x),'[]'),
    'by_day',coalesce((select jsonb_agg(to_jsonb(x)) from (select * from days order by date limit lim offset off) x),'[]'),
    'next_offset',case when greatest((select count(*) from task_groups),(select count(*) from category_groups),(select count(*) from days))>off+lim then off+lim else null end)
    into result;
  return result;
end $$;

create or replace function private.flowtime_read(operation text, input jsonb default '{}') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_variable
declare u uuid:=private.flowtime_actor(operation in ('session','settings') or coalesce(input->>'trash','exclude')<>'exclude');
  lim integer:=coalesce((input->>'limit')::integer,50); off integer:=coalesce((input->>'offset')::integer,0);
  rev text; fingerprint text; rows jsonb; total bigint; state jsonb; timer_rev uuid; result jsonb;
  zone text; from_time timestamptz:=(input->>'from')::timestamptz; to_time timestamptz:=(input->>'to')::timestamptz;
begin
  if lim not between 1 and 100 or off<0 or octet_length(input::text)>16384 then raise exception using errcode='22023',message='Invalid page or payload size.'; end if;
  if from_time is not null and to_time is not null and to_time<=from_time then raise exception using errcode='22023',message='Use an increasing date range.'; end if;
  select md5(coalesce(jsonb_object_agg(dataset,revision)::text,'{}')) into rev
    from private.flowtime_revisions where user_id=u and dataset=any(case
      when operation in ('sessions','session','summary') then array['sessions','tasks','categories']
      when operation='tasks' then array['tasks','categories'] else array[operation] end);
  if operation='summary' then
    zone:=coalesce(input->>'timezone',(select timezone from public.user_settings where user_id=u),'UTC');
    input:=input||jsonb_build_object('timezone',zone);
    if input->>'period' is not null and input->>'anchor' is null then
      input:=input||jsonb_build_object('anchor',(now() at time zone zone)::date);
    end if;
  end if;
  fingerprint:=md5((input-'cursor'-'offset'-'limit')::text);
  if input->'cursor' is not null and input->'cursor'<>'null'::jsonb then
    if input->'cursor'->>'revision' is distinct from rev::text or input->'cursor'->>'filter' is distinct from fingerprint then
      raise sqlstate 'PGRST' using
        message='{"code":"40001","message":"Data or filters changed. Restart pagination."}',
        detail='{"status":409,"headers":{}}';
    end if;
    off:=(input->'cursor'->>'offset')::integer;
    if off is null or off<0 then raise exception using errcode='22023',message='Invalid cursor.'; end if;
  end if;
  if operation='timer' then
    select t.state,t.revision into state,timer_rev from public.active_timers t where user_id=u;
    state:=coalesce(state,jsonb_build_object('phase','idle','selectedTaskId',null,'startedAt',null,'breakEndAt',null,'workSeconds',0,'breakTotal',0,'runawayDetected',false));
    if state->>'phase'='working' then state:=state||jsonb_build_object('workSeconds',greatest(0,least(21600,floor(extract(epoch from now()-coalesce((state->>'runStartedAt')::timestamptz,(state->>'startedAt')::timestamptz)))::integer))); end if;
    -- A read cannot persist a transition. Keep the revision so the next
    -- command can finalize the same expired break.
    if state->>'phase'='breaking' and (state->>'breakEndAt')::timestamptz<=now() then
      state:=state||jsonb_build_object('phase','done','breakEndAt',null);
    end if;
    return jsonb_build_object('state',state,'revision',timer_rev,'server_time',now(),'observed_at',now(),'source','server_state','may_be_stale',true,
      'snapshot',jsonb_build_object('phase',state->'phase','selectedTaskId',state->'selectedTaskId','startedAt',state->'startedAt',
        'breakEndAt',state->'breakEndAt','workSeconds',state->'workSeconds','breakSeconds',state->'breakTotal'),
      'settings',coalesce((select jsonb_build_object('timezone',timezone,'break_divisor',break_divisor) from public.user_settings where user_id=u),jsonb_build_object('timezone','UTC','break_divisor',5)));
  elsif operation='settings' then
    return coalesce((select to_jsonb(s)-'user_id' from public.user_settings s where user_id=u),
      jsonb_build_object('timezone','UTC','break_divisor',5,'chime_enabled',true,'chime_id','classic-rise','focus_mode_lock',true,'shortcuts_enabled',true,'revision',null));
  elsif operation='summary' then
    result:=private.flowtime_summary(u,input||jsonb_build_object('offset',off,'limit',lim));
    return result||jsonb_build_object('revision',rev::text,'next_cursor',case when result->>'next_offset' is not null then jsonb_build_object('offset',result->'next_offset','revision',rev::text,'filter',fingerprint) else null end);
  elsif operation='revisions' then
    return coalesce((select jsonb_object_agg(dataset,revision::text) from private.flowtime_revisions where user_id=u),'{}');
  elsif operation='tasks' then
    with matching as (select t.*,to_jsonb(c) as categories,c.deleted_at as category_deleted_at from public.tasks t
      left join public.categories c on c.id=t.category_id and c.user_id=u where t.user_id=u
      and (not(input ? 'ids') or t.id in (select value::uuid from jsonb_array_elements_text(input->'ids')))
      and (not(input ? 'category_id') or t.category_id is not distinct from (input->>'category_id')::uuid)
      and (coalesce(input->>'status','active')='all' or (input->>'status'='completed' and t.completed_at is not null) or (coalesce(input->>'status','active')='active' and t.completed_at is null))
      and (coalesce(input->>'trash','exclude')='include' or (input->>'trash'='only' and (t.deleted_at is not null or c.deleted_at is not null)) or (coalesce(input->>'trash','exclude')='exclude' and t.deleted_at is null and c.deleted_at is null))
      and (coalesce(input->>'query','')='' or strpos(lower(t.name||' '||coalesce(t.notes,'')),lower(input->>'query'))>0)
      and (not coalesce((input->>'selectable')::boolean,false) or (t.completed_at is null and t.deleted_at is null and (t.category_id is null or (c.id is not null and c.archived_at is null and c.deleted_at is null)))))
    select (select count(*) from matching),coalesce((select jsonb_agg(to_jsonb(x)) from (select * from matching order by position,created_at,id limit lim offset off) x),'[]') into total,rows;
  elsif operation='categories' then
    with matching as (select * from public.categories c where user_id=u
      and (coalesce(input->>'trash','exclude')='include' or (input->>'trash'='only' and deleted_at is not null) or (coalesce(input->>'trash','exclude')='exclude' and deleted_at is null))
      and (coalesce(input->>'query','')='' or strpos(lower(name),lower(input->>'query'))>0)
      and (not(input ? 'archived') or (archived_at is not null)=(input->>'archived')::boolean))
    select (select count(*) from matching),coalesce((select jsonb_agg(to_jsonb(x)) from (select * from matching order by position,created_at,id limit lim offset off) x),'[]') into total,rows;
  elsif operation in ('sessions','session') then
    zone:=coalesce(input->>'timezone',(select timezone from public.user_settings where user_id=u),'UTC');
    with matching as (select s.*,
      to_jsonb(t)||jsonb_build_object('categories',to_jsonb(c)) as tasks
      from public.sessions s
      left join public.tasks t on t.id=s.task_id and t.user_id=u and t.deleted_at is null
        and not exists(select 1 from public.categories parent where parent.id=t.category_id and parent.user_id=u and parent.deleted_at is not null)
      left join public.categories c on c.id=t.category_id and c.user_id=u
      where s.user_id=u and (operation<>'session' or s.id=(input->>'id')::uuid)
      and (coalesce(input->>'trash','exclude')='include' or (input->>'trash'='only' and s.deleted_at is not null) or (coalesce(input->>'trash','exclude')='exclude' and s.deleted_at is null))
      and (from_time is null or s.ended_at>from_time) and (to_time is null or s.started_at<to_time)
      and (not(input ? 'task_id') or (case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.task_id_snapshot else s.task_id end) is not distinct from (input->>'task_id')::uuid)
      and (not(input ? 'category_id') or (case when s.task_id_snapshot is not null or s.task_name_snapshot is not null then s.category_id_snapshot else c.id end) is not distinct from (input->>'category_id')::uuid)
      and (coalesce(input->>'query','')='' or strpos(lower(coalesce(case when s.task_id_snapshot is not null or s.task_name_snapshot is not null
        then s.task_name_snapshot else t.name end,'')||' '||coalesce(case when s.task_id_snapshot is not null or s.task_name_snapshot is not null
        then s.category_name_snapshot else c.name end,'')||' '||coalesce(s.notes,'')),lower(input->>'query'))>0
        or (input ? 'date_format' and strpos(to_char(s.started_at at time zone zone,
          left(input->>'date_format',40)),input->>'query')>0)
        or (input ? 'date_format' and s.category_name_snapshot is null and
          (s.task_id_snapshot is not null or s.task_name_snapshot is not null or c.id is null)
          and strpos('uncategorized',lower(input->>'query'))>0)))
    select (select count(*) from matching),coalesce((select jsonb_agg(to_jsonb(x)) from (select * from matching order by
      case when input->>'order'='newest' then started_at end desc,
      case when input->>'order'='newest' then id end desc,started_at,id limit lim offset off) x),'[]') into total,rows;
    if operation='session' then
      if total=0 then raise exception using errcode='P0002',message='Session not found.'; end if;
      return rows->0;
    end if;
  else raise exception using errcode='22023',message='Unknown read operation.'; end if;
  return jsonb_build_object('items',rows,'total',total,'revision',rev::text,'next_offset',case when off+lim<total then off+lim else null end,
    'next_cursor',case when off+lim<total then jsonb_build_object('offset',off+lim,'revision',rev::text,'filter',fingerprint) else null end);
end $$;

create or replace function private.flowtime_command(operation text, input jsonb, request_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_variable
declare u uuid:=private.flowtime_actor(operation<>'legacy_tasks'); receipt private.flowtime_commands; result jsonb;
begin
  if request_id is null or octet_length(input::text)>16384 then raise exception using errcode='22023',message='A request ID and a payload under 16 KiB are required.'; end if;
  if operation in ('empty_trash','recover_sessions') and auth.jwt()->>'client_id' is not null then
    raise exception using errcode='42501',message='Recovery and Empty Trash are available only in the Flowtime app.';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text,0));
  if operation='legacy_tasks' and exists (
    select 1 from jsonb_array_elements(input->'operations') o
    join public.tasks t on t.id=(o->>'id')::uuid and t.user_id=u
    left join public.categories c on c.id=t.category_id and c.user_id=u
    where t.deleted_at is not null or c.deleted_at is not null
  ) then raise exception using errcode='P0002',message='Task not found.'; end if;
  select * into receipt from private.flowtime_commands c where c.user_id=u and c.request_id=flowtime_command.request_id;
  if found then
    if receipt.result='null'::jsonb then
      raise exception using errcode='23505',message='The original result was permanently deleted.';
    end if;
    if receipt.operation<>operation or receipt.input<>input then raise exception using errcode='23505',message='Request ID was already used with different arguments.'; end if;
    return receipt.result;
  end if;
  perform set_config('flowtime.command','on',true);
  if operation in ('empty_trash','recover_sessions') then
    if (operation='recover_sessions' or input ? 'expected_revisions')
      and input->'expected_revisions' is distinct from private.flowtime_read('revisions','{}') then
      raise sqlstate 'PGRST' using
        message='{"code":"40001","message":"History changed. Review the latest records before continuing."}',
        detail='{"status":409,"headers":{}}';
    end if;
  end if;
  if operation='recover_sessions' then
    perform private.flowtime_keys(input,array['expected_revisions','expected_timer_revision','operations']);
    if not (input ? 'expected_timer_revision') or (input->>'expected_timer_revision')::uuid is distinct from
        (select revision from public.active_timers where user_id=u) then
      raise sqlstate 'PGRST' using
        message='{"code":"40001","message":"Timer changed. Compare with saved history again."}',
        detail='{"status":409,"headers":{}}';
    end if;
    if exists(select 1 from jsonb_array_elements(input->'operations') o where o->>'action' is distinct from 'create')
      then raise exception using errcode='22023',message='Recovery can only add reviewed entries.'; end if;
    result:=private.flowtime_manage(u,'sessions',input->'operations');
  elsif operation='timer' then result:=private.flowtime_timer(u,input);
  elsif operation='empty_trash' then
    perform private.flowtime_keys(input,array['confirmed','expected_revisions']);
    if input->'confirmed' is distinct from 'true'::jsonb then
      raise exception using errcode='22023',message='Confirm permanent deletion before emptying Trash.';
    end if;
    delete from public.sessions where user_id=u and deleted_at is not null;
    delete from public.tasks t where t.user_id=u and (t.deleted_at is not null or exists(
      select 1 from public.categories c where c.id=t.category_id and c.user_id=u and c.deleted_at is not null));
    delete from public.categories where user_id=u and deleted_at is not null;
    perform private.flowtime_redact_receipts(u);
    result:=jsonb_build_object('emptied',true);
  elsif operation='settings' then result:=private.flowtime_settings(u,input);
  elsif operation in ('tasks','categories','sessions','legacy_tasks') then
    perform private.flowtime_keys(input,array['operations','confirmed']);
    if (select count(*) from jsonb_array_elements(input->'operations') v where v->>'action'='trash')>1
      and not coalesce((input->>'confirmed')::boolean,false) then
      raise exception using errcode='22023',message='Confirm the exact records before a bulk trash operation.';
    end if;
    if operation='legacy_tasks' then
      if exists(select 1 from jsonb_array_elements(input->'operations') o where o->>'action' not in ('create','update')) then
        raise exception using errcode='42501',message='Expanded control is required.';
      end if;
      perform private.flowtime_keys(o,array['action','id','name','category_id','completed']) from jsonb_array_elements(input->'operations') o;
    end if;
    result:=private.flowtime_manage(u,case when operation='legacy_tasks' then 'tasks' else operation end,input->'operations');
  else raise exception using errcode='22023',message='Unknown command.'; end if;
  insert into private.flowtime_commands(user_id,request_id,operation,input,result) values(u,request_id,operation,input,result);
  return result;
end $$;
