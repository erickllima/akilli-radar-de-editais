-- Commercial Radar: server-only staging, review and atomic publication.
-- No changes to existing opportunities, users or subscription policies.
create table public.radar_ingestion_queue (
  url text primary key check (url like 'https://%'),
  candidate jsonb not null check (jsonb_typeof(candidate)='object'),
  payload jsonb,
  evidence jsonb not null default '[]'::jsonb check (jsonb_typeof(evidence)='array'),
  status text not null default 'pending' check (status in ('pending','validated','approved','published','review')),
  reason text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  validated_at timestamptz,
  approved_at timestamptz,
  published_at timestamptz,
  opportunity_id uuid references public.opportunities(id) on delete set null,
  check (status not in ('validated','approved','published') or (payload is not null and validated_at is not null and jsonb_array_length(evidence)>0)),
  check (status not in ('approved','published') or approved_at is not null)
);
create index radar_ingestion_queue_status_seen_idx on public.radar_ingestion_queue(status,first_seen_at);
alter table public.radar_ingestion_queue enable row level security;
revoke all on public.radar_ingestion_queue from public,anon,authenticated;
grant select,insert,update on public.radar_ingestion_queue to service_role;

create table public.radar_delivery_days (
  delivery_day date primary key,
  inserted_count integer not null default 0 check (inserted_count between 0 and 15)
);
alter table public.radar_delivery_days enable row level security;
revoke all on public.radar_delivery_days from public,anon,authenticated;
grant select,insert,update on public.radar_delivery_days to service_role;

create function public.radar_stage_candidate(p_candidate jsonb,p_payload jsonb default null,p_evidence jsonb default '[]'::jsonb,p_reason text default null)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_url text := p_candidate->>'url';
  v_status text;
begin
  if v_url is null or v_url not like 'https://%' or nullif(p_candidate->>'source','') is null or nullif(p_candidate->>'institution','') is null then
    raise exception 'Invalid candidate';
  end if;
  if p_payload is not null then
    if jsonb_typeof(p_payload)<>'object' or p_payload->>'status' is distinct from 'open' or nullif(p_payload->>'source_key','') is null or nullif(p_payload->>'eligibility','') is null
       or coalesce(jsonb_typeof(p_evidence),'')<>'array' or jsonb_array_length(p_evidence)=0 or p_payload->>'official_url' is distinct from v_url then
      raise exception 'Invalid staged payload';
    end if;
    if p_payload->>'deadline_precision'='datetime' then
      p_payload := jsonb_set(p_payload,'{deadline_precision}','"timestamp"'::jsonb);
    end if;
  end if;
  insert into public.radar_ingestion_queue(url,candidate,payload,evidence,status,reason,validated_at)
  values(v_url,p_candidate,p_payload,p_evidence,case when p_payload is null then 'pending' else 'validated' end,p_reason,case when p_payload is not null then now() end)
  on conflict(url) do update set
    last_seen_at=now(),
    candidate=excluded.candidate,
    payload=case when excluded.payload is not null then excluded.payload else radar_ingestion_queue.payload end,
    evidence=case when excluded.payload is not null then excluded.evidence else radar_ingestion_queue.evidence end,
    status=case when excluded.payload is not null then 'validated' else radar_ingestion_queue.status end,
    validated_at=case when excluded.payload is not null then now() else radar_ingestion_queue.validated_at end,
    reason=excluded.reason
  where radar_ingestion_queue.status not in ('approved','published');
  select status into v_status from public.radar_ingestion_queue where url=v_url;
  return jsonb_build_object('url',v_url,'status',v_status);
end; $$;

create function public.radar_daily_remaining()
returns integer language sql stable security invoker set search_path = '' as $$
  select greatest(0,15-greatest(
    (select count(*)::int from public.opportunities where created_at >= date_trunc('day',now() at time zone 'America/Recife') at time zone 'America/Recife' and created_at < (date_trunc('day',now() at time zone 'America/Recife')+interval '1 day') at time zone 'America/Recife'),
    coalesce((select inserted_count from public.radar_delivery_days where delivery_day=(now() at time zone 'America/Recife')::date),0)
  ));
$$;

create function public.radar_publish_approved(p_url text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  q public.radar_ingestion_queue%rowtype;
  o public.opportunities%rowtype;
  existing_id uuid;
  existing_status text;
  existing_key text;
  match_count integer;
  v_day date := (now() at time zone 'America/Recife')::date;
  v_count integer;
  v_action text;
begin
  -- Serialize new deliveries and identity resolution, including concurrent direct writers.
  perform pg_advisory_xact_lock(731095,15);
  select * into q from public.radar_ingestion_queue where url=p_url for update;
  if not found then raise exception 'Candidate not found'; end if;
  if q.status='published' then return jsonb_build_object('action','already_published','id',q.opportunity_id); end if;
  if q.status<>'approved' or q.approved_at is null or q.validated_at < now()-interval '24 hours' then raise exception 'Fresh validation and explicit approval required'; end if;
  select * into o from jsonb_populate_record(null::public.opportunities,q.payload);
  if o.status is distinct from 'open' or o.deadline is null or o.deadline<=now()
     or (o.opens_at is not null and o.opens_at>now()) or o.deadline_precision not in ('timestamp','date')
     or o.verified_at is null or o.verified_at>now()+interval '5 minutes' or o.verified_at<now()-interval '24 hours'
     or nullif(btrim(o.title),'') is null or nullif(btrim(o.institution),'') is null or nullif(btrim(o.source_key),'') is null
     or nullif(btrim(o.theme),'') is null or nullif(btrim(o.resource_type),'') is null or nullif(btrim(o.eligibility),'') is null
     or coalesce(cardinality(o.interests),0)=0 or o.official_url is distinct from q.url or coalesce(o.evidence_url,'') not like 'https://%' then
    raise exception 'Invalid or expired opportunity';
  end if;
  lock table public.opportunities in share row exclusive mode;
  select count(*) into match_count from public.opportunities x where x.source_key=o.source_key or x.official_url=o.official_url or (lower(btrim(x.title))=lower(btrim(o.title)) and lower(btrim(x.institution))=lower(btrim(o.institution)));
  if match_count>1 then raise exception 'Ambiguous duplicate: manual review'; end if;
  if match_count=1 then
    select id,status,source_key into existing_id,existing_status,existing_key from public.opportunities x where x.source_key=o.source_key or x.official_url=o.official_url or (lower(btrim(x.title))=lower(btrim(o.title)) and lower(btrim(x.institution))=lower(btrim(o.institution)));
    if existing_status in ('closed','revoked','suspended') then raise exception 'Manual review of previous status required'; end if;
    -- The approved payload is the current verified version. Retain canonical identity.
    update public.opportunities set
      title=o.title,institution=o.institution,theme=o.theme,interests=o.interests,amount=o.amount,amount_scope=o.amount_scope,resource_type=o.resource_type,counterpart=o.counterpart,official_url=o.official_url,application_url=o.application_url,summary=o.summary,eligibility=o.eligibility,ict_requirement=o.ict_requirement,geography=o.geography,opens_at=o.opens_at,deadline=o.deadline,status='open',verified_at=o.verified_at,evidence_url=o.evidence_url,deadline_precision=o.deadline_precision,proponent_types=o.proponent_types,partner_types=o.partner_types,eligible_states=o.eligible_states,national_scope=o.national_scope,requires_cnpj=o.requires_cnpj,requires_ict=o.requires_ict,requires_counterpart=o.requires_counterpart,eligible_stages=o.eligible_stages,extra_requirements=o.extra_requirements,territorial_scope=o.territorial_scope,eligible_municipalities=o.eligible_municipalities
    where id=existing_id;
    v_action:='updated';
  else
    if public.radar_daily_remaining()<=0 then
      return jsonb_build_object('action','deferred','reason','daily_limit','remaining',0);
    end if;
    -- Server controls id, created_at and canonical key; untrusted payload cannot set them.
    insert into public.opportunities(title,institution,theme,interests,amount,amount_scope,resource_type,counterpart,official_url,application_url,summary,eligibility,ict_requirement,geography,opens_at,deadline,status,verified_at,source_key,evidence_url,created_at,deadline_precision,proponent_types,partner_types,eligible_states,national_scope,requires_cnpj,requires_ict,requires_counterpart,eligible_stages,extra_requirements,territorial_scope,eligible_municipalities)
    values(o.title,o.institution,o.theme,o.interests,o.amount,o.amount_scope,o.resource_type,o.counterpart,o.official_url,o.application_url,o.summary,o.eligibility,o.ict_requirement,o.geography,o.opens_at,o.deadline,'open',o.verified_at,o.source_key,o.evidence_url,now(),o.deadline_precision,o.proponent_types,o.partner_types,o.eligible_states,o.national_scope,o.requires_cnpj,o.requires_ict,o.requires_counterpart,o.eligible_stages,o.extra_requirements,o.territorial_scope,o.eligible_municipalities)
    returning id into existing_id;
    insert into public.radar_delivery_days(delivery_day,inserted_count) values(v_day,1)
      on conflict(delivery_day) do update set inserted_count=radar_delivery_days.inserted_count+1;
    v_action:='inserted';
  end if;
  update public.radar_ingestion_queue set status='published',published_at=now(),opportunity_id=existing_id where url=p_url;
  return jsonb_build_object('action',v_action,'id',existing_id,'remaining',public.radar_daily_remaining());
end; $$;

revoke execute on function public.radar_stage_candidate(jsonb,jsonb,jsonb,text) from public,anon,authenticated;
revoke execute on function public.radar_daily_remaining() from public,anon,authenticated;
revoke execute on function public.radar_publish_approved(text) from public,anon,authenticated;
grant execute on function public.radar_stage_candidate(jsonb,jsonb,jsonb,text) to service_role;
grant execute on function public.radar_daily_remaining() to service_role;
grant execute on function public.radar_publish_approved(text) to service_role;
