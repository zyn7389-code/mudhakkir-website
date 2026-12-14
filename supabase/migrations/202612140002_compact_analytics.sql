-- Apply small tracking events inside Postgres instead of transferring the
-- complete visitor registry for every GET + compare-and-set update.
create or replace function public.mudhakkir_track_event(p_state_key text, p_event jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = pg_catalog, public
as $$
declare
  s jsonb;
  previous_at timestamptz;
  event_type text := p_event->>'type';
  visitor text := coalesce(p_event->>'visitorId', '');
  item_id text := coalesce(p_event->>'itemId', '');
  item_title text := coalesce(p_event->>'itemTitle', '');
  page_path text := coalesce(p_event->>'path', '');
  duration integer := coalesce((p_event->>'durationSeconds')::integer, 0);
  session_total integer := coalesce((p_event->>'sessionTotalSeconds')::integer, 0);
  today text := to_char(clock_timestamp() at time zone 'UTC', 'YYYY-MM-DD');
  visits bigint;
  oldest_visitor text;
  recent jsonb;
  entry jsonb;
begin
  if p_state_key is null or p_state_key !~ '^(preview:|development:)?analytics:period:[0-9]{4}-[0-9]{2}-[0-9]{2}$'
    or p_event is null or jsonb_typeof(p_event) <> 'object'
    or event_type is null or event_type not in ('pageview','heartbeat','session_end','read_item','download_pdf')
    or octet_length(p_event::text) > 10000
    or (visitor <> '' and (visitor !~ '^[A-Za-z0-9_-]{1,80}$' or visitor = '__proto__'))
    or length(item_title) > 200 or length(page_path) > 300
    or duration < 0 or duration > 600 or session_total < 0 or session_total > 86400
    or (event_type in ('read_item','download_pdf') and item_id !~ '^[A-Za-z0-9_-]{1,120}$')
    or (event_type = 'heartbeat' and duration = 0)
    or (event_type = 'session_end' and duration = 0 and session_total = 0)
  then raise exception 'Invalid analytics event'; end if;

  insert into public.mudhakkir_state(key,value) values(p_state_key,'{}')
    on conflict (key) do nothing;
  select value, updated_at into s, previous_at from public.mudhakkir_state
    where key = p_state_key for update;
  s := jsonb_build_object('totalVisitors',0,'pageViews',0,'totalReadingSeconds',0,
    'totalDownloads',0,'knownVisitors','{}'::jsonb,'dailyVisits','{}'::jsonb,
    'materialsReadCount','{}'::jsonb,'itemDownloads','{}'::jsonb,'recentSessions','[]'::jsonb) || s;

  if event_type = 'pageview' then
    s := jsonb_set(s,'{pageViews}',to_jsonb((s->>'pageViews')::bigint + 1));
    if visitor <> '' and not (s->'knownVisitors' ? visitor) then
      s := jsonb_set(s,'{totalVisitors}',to_jsonb((s->>'totalVisitors')::bigint + 1));
      visits := coalesce((s->'dailyVisits'->>today)::bigint,0) + 1;
      s := jsonb_set(s,array['dailyVisits',today],to_jsonb(visits));
    end if;
    if visitor <> '' then
      if (select count(*) from jsonb_object_keys(s->'knownVisitors')) > 5000 then
        select key into oldest_visitor from jsonb_each(s->'knownVisitors') limit 1;
        s := jsonb_set(s,'{knownVisitors}',(s->'knownVisitors') - oldest_visitor);
      end if;
      s := jsonb_set(s,array['knownVisitors',visitor],'true'::jsonb);
    end if;
  elsif event_type in ('heartbeat','session_end') then
    s := jsonb_set(s,'{totalReadingSeconds}',to_jsonb((s->>'totalReadingSeconds')::bigint + duration));
  elsif event_type = 'read_item' then
    visits := coalesce((s->'materialsReadCount'->item_id->>'views')::bigint,0) + 1;
    s := jsonb_set(s,array['materialsReadCount',item_id],jsonb_build_object('title',item_title,'views',visits));
  elsif event_type = 'download_pdf' then
    s := jsonb_set(s,'{totalDownloads}',to_jsonb((s->>'totalDownloads')::bigint + 1));
    visits := coalesce((s->'itemDownloads'->>item_id)::bigint,0) + 1;
    s := jsonb_set(s,array['itemDownloads',item_id],to_jsonb(visits));
  end if;

  if event_type in ('read_item','download_pdf') or (event_type = 'session_end' and session_total >= 10) then
    entry := jsonb_build_object('date',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      'durationSeconds',case when event_type = 'session_end' then session_total else 0 end,
      'page',coalesce(nullif(item_title,''),nullif(page_path,''),'تصفح عام'),'type',event_type);
    select coalesce(jsonb_agg(value order by n),'[]'::jsonb) into recent
      from jsonb_array_elements(jsonb_build_array(entry) || (s->'recentSessions')) with ordinality as e(value,n) where n <= 50;
    s := jsonb_set(s,'{recentSessions}',recent);
  end if;
  update public.mudhakkir_state set value = s,
    updated_at = greatest(clock_timestamp(),previous_at + interval '1 microsecond') where key = p_state_key;
  return jsonb_build_object('totalVisitors',(s->>'totalVisitors')::bigint,'pageViews',(s->>'pageViews')::bigint);
end;
$$;

revoke all on function public.mudhakkir_track_event(text,jsonb) from public, anon, authenticated;
grant execute on function public.mudhakkir_track_event(text,jsonb) to service_role;
comment on function public.mudhakkir_track_event(text,jsonb) is
  'Server-only atomic analytics deltas; returns counters without visitor registry.';
notify pgrst, 'reload schema';
