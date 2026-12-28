-- Radar collector database receipts (v2). No changes to application write policies.
create or replace function public.radar_start_ingestion_v2(p_mode text,p_delivery_day date)
returns uuid language plpgsql security invoker set search_path='' as $$
declare v_id uuid; v_started timestamptz := clock_timestamp(); v_baseline jsonb;
begin
  if p_mode is null or p_mode not in ('daily','recovery') or p_delivery_day is null then
    raise exception 'invalid ingestion mode/date';
  end if;
  if p_mode='daily' and p_delivery_day<>(v_started at time zone 'America/Recife')::date then
    raise exception 'daily delivery day must equal current Recife day';
  end if;
  select coalesce(jsonb_object_agg(o.source_key,jsonb_build_object('id',o.id,'status',o.status,'deadline',o.deadline,'deadline_precision',o.deadline_precision,'verified_at',o.verified_at,'evidence_url',o.evidence_url)), '{}'::jsonb)
  into v_baseline from public.opportunities o;
  insert into public.ingestion_runs(started_at,status,source_report,inserted_count,updated_count)
  values(v_started,'running',jsonb_build_object('persistence_v2',jsonb_build_object(
    'version',2,'mode',p_mode,'delivery_day',p_delivery_day,'verified',false,'result','running',
    'baseline',v_baseline,'items','[]'::jsonb,'coverage','{}'::jsonb,'counts','{}'::jsonb)),0,0)
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.radar_verify_ingestion_v2(
  p_run_id uuid,p_items jsonb,p_coverage jsonb,p_finish boolean)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
  v_r public.ingestion_runs%rowtype; v_prev jsonb; v_baseline jsonb;
  v_q public.radar_ingestion_queue%rowtype; v_o public.opportunities%rowtype;
  v_item jsonb; v_expected jsonb; v_key text; v_url text; v_source text; v_outcome text;
  v_old jsonb; v_problem text; v_entries jsonb := '[]'::jsonb;
  v_keys text[] := array[]::text[]; v_urls text[] := array[]::text[];
  v_sources text[] := array[]::text[]; v_insert_ids uuid[] := array[]::uuid[];
  v_update_ids uuid[] := array[]::uuid[]; v_closed_ids uuid[] := array[]::uuid[];
  v_duplicate_count int:=0; v_rejected_count int:=0; v_review_count int:=0;
  v_errors int:=0; v_candidates int:=0; v_unlisted_queue int:=0; v_unlisted_catalog int:=0;
  v_lot_count int:=0; v_i int; v_receipt jsonb; v_status text; v_result text;
  v_counts jsonb; v_complete boolean; v_readback_ok boolean; v_at timestamptz;
begin
  if p_items is null or jsonb_typeof(p_items)<>'array' or p_coverage is null or jsonb_typeof(p_coverage)<>'object' or p_finish is null then
    raise exception 'invalid manifest/coverage/finalization flag';
  end if;
  select * into v_r from public.ingestion_runs where id=p_run_id for update;
  if not found or v_r.source_report#>>'{persistence_v2,version}' is distinct from '2' then
    raise exception 'unknown v2 run';
  end if;
  if v_r.status<>'running' or v_r.completed_at is not null then
    raise exception 'run already finalized: %',v_r.status;
  end if;
  v_prev:=v_r.source_report->'persistence_v2';
  v_baseline:=v_prev->'baseline';
  for v_item in select value from jsonb_array_elements(p_items) loop
    v_url:=nullif(v_item->>'url',''); v_source:=nullif(v_item->>'source_key','');
    v_outcome:=v_item->>'outcome';
    v_key:=coalesce(v_url,'catalog:'||v_source);
    v_expected:=v_item->'expected';
    v_problem:=null; v_q:=null; v_o:=null; v_old:=null;
    if v_key is null or v_key=any(v_keys) then
      raise exception 'missing or repeated manifest identity';
    end if;
    v_keys:=array_append(v_keys,v_key);
    if v_url is not null then
      v_candidates:=v_candidates+1; v_urls:=array_append(v_urls,v_url);
      select * into v_q from public.radar_ingestion_queue where url=v_url;
    end if;
    if v_source is not null then
      v_sources:=array_append(v_sources,v_source);
      select * into v_o from public.opportunities where source_key=v_source;
      v_old:=v_baseline->v_source;
    end if;
    if v_outcome is null or v_outcome not in ('inserted','updated','duplicate','rejected','review','closed','error') then
      v_problem:='invalid_outcome';
    elsif v_outcome='error' then
      v_problem:='declared_error';
    elsif v_url is not null and (v_q.url is null or v_q.last_seen_at<v_r.started_at) then
      v_problem:='queue_not_written_this_run';
    elsif v_outcome in ('rejected','review') then
      if v_url is null or v_q.status is distinct from v_outcome or nullif(btrim(v_q.reason),'') is null then
        v_problem:='queue_status_or_reason_mismatch';
      end if;
    elsif v_o.id is null then
      v_problem:='catalog_identity_missing';
    elsif v_url is not null and (v_q.status is distinct from 'published' or v_q.opportunity_id is distinct from v_o.id) then
      v_problem:='queue_catalog_link_mismatch';
    elsif v_url is null and v_outcome in ('inserted','duplicate') then
      v_problem:='candidate_url_required';
    elsif v_outcome='inserted' and (v_old is not null or v_o.created_at is null or v_o.created_at<v_r.started_at or v_o.verified_at is null or v_o.verified_at<v_r.started_at or v_o.status<>'open' or nullif(v_o.evidence_url,'') is null or (v_o.deadline is not null and v_o.deadline<=clock_timestamp()) or (v_o.opens_at is not null and v_o.opens_at>clock_timestamp())) then
      v_problem:='not_a_new_verified_open_opportunity';
    elsif v_outcome in ('updated','closed','duplicate') and (v_old is null or (v_old->>'id')::uuid is distinct from v_o.id) then
      v_problem:='not_the_existing_opportunity';
    elsif v_outcome='updated' and v_o.verified_at is not distinct from (v_old->>'verified_at')::timestamptz and v_o.status is not distinct from v_old->>'status' and v_o.deadline is not distinct from (v_old->>'deadline')::timestamptz and v_o.deadline_precision is not distinct from v_old->>'deadline_precision' and v_o.evidence_url is not distinct from v_old->>'evidence_url' then
      v_problem:='no_observed_catalog_update';
    elsif v_outcome='closed' and (v_o.status<>'closed' or v_old->>'status'='closed' or v_o.deadline is null or v_o.deadline>clock_timestamp()) then
      v_problem:='expiration_not_confirmed';
    elsif v_outcome='duplicate' and v_o.created_at>=v_r.started_at then
      v_problem:='new_item_claimed_as_duplicate';
    end if;
    if v_problem is null and v_outcome in ('inserted','updated','closed') then
      if v_expected is null or jsonb_typeof(v_expected)<>'object' or not (v_expected ?& array['status','deadline','deadline_precision','evidence_url']) then
        v_problem:='expected_fields_required';
      else
        begin
          if v_o.status is distinct from v_expected->>'status' or v_o.deadline is distinct from (v_expected->>'deadline')::timestamptz or v_o.deadline_precision is distinct from v_expected->>'deadline_precision' or v_o.evidence_url is distinct from v_expected->>'evidence_url' then
            v_problem:='persisted_fields_mismatch';
          end if;
        exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
          v_problem:='invalid_expected_deadline';
        end;
      end if;
    end if;
    if v_problem is not null then
      v_errors:=v_errors+1;
    elsif v_outcome='inserted' and not(v_o.id=any(v_insert_ids)) then
      v_insert_ids:=array_append(v_insert_ids,v_o.id);
    elsif v_outcome='updated' and not(v_o.id=any(v_update_ids)) then
      v_update_ids:=array_append(v_update_ids,v_o.id);
    elsif v_outcome='closed' and not(v_o.id=any(v_closed_ids)) then
      v_closed_ids:=array_append(v_closed_ids,v_o.id);
      if not(v_o.id=any(v_update_ids)) then v_update_ids:=array_append(v_update_ids,v_o.id); end if;
    elsif v_outcome='duplicate' then v_duplicate_count:=v_duplicate_count+1;
    elsif v_outcome='rejected' then v_rejected_count:=v_rejected_count+1;
    elsif v_outcome='review' then v_review_count:=v_review_count+1;
    end if;
    v_entries:=v_entries||jsonb_build_array(jsonb_build_object(
      'identity',v_key,'url',v_url,'source_key',v_source,'outcome',v_outcome,
      'verified',v_problem is null,'error',v_problem,'opportunity_id',v_o.id,
      'queue_status',v_q.status,'queue_last_seen_at',v_q.last_seen_at,'catalog_status',v_o.status,
      'catalog_created_at',v_o.created_at,'catalog_verified_at',v_o.verified_at,
      'deadline',v_o.deadline,'deadline_precision',v_o.deadline_precision,
      'evidence_url',v_o.evidence_url,'declared_expected',v_expected));
  end loop;
  -- No cumulative checkpoint may omit an identity already registered.
  if exists(select 1 from jsonb_array_elements(coalesce(v_prev->'items','[]'::jsonb)) j where not((j->>'identity')=any(v_keys))) then
    raise exception 'manifest omitted an earlier checkpoint identity';
  end if;
  select count(*) into v_unlisted_queue from public.radar_ingestion_queue q
    where q.last_seen_at>=v_r.started_at and not(q.url=any(v_urls));
  select count(*) into v_unlisted_catalog from public.opportunities o
    where (o.created_at>=v_r.started_at or o.verified_at>=v_r.started_at)
      and not(o.source_key=any(v_sources));

  for v_i in 1..6 loop
    if p_coverage->v_i::text->>'status'='complete'
       and jsonb_typeof(p_coverage->v_i::text->'sources')='array' then
      if jsonb_array_length(p_coverage->v_i::text->'sources')>0 then
        v_lot_count:=v_lot_count+1;
      end if;
    end if;
  end loop;
  v_readback_ok:=v_errors=0 and v_unlisted_queue=0 and v_unlisted_catalog=0;
  v_complete:=v_readback_ok and v_lot_count=6;
  v_counts:=jsonb_build_object(
    'candidates',v_candidates,'inserted',cardinality(v_insert_ids),'updated',cardinality(v_update_ids),
    'closed',cardinality(v_closed_ids),'duplicates',v_duplicate_count,'rejected',v_rejected_count,
    'review',v_review_count,'errors',v_errors,'unmanifested_queue',v_unlisted_queue,
    'unmanifested_catalog',v_unlisted_catalog,'lots_complete',v_lot_count);
  v_status:=case when not p_finish then 'running' when v_complete then 'success'
    when not v_readback_ok or (v_lot_count=0 and jsonb_array_length(p_items)=0) then 'failed' else 'partial' end;
  v_result:=case when not p_finish then 'running' when v_status<>'success' then v_status
    when cardinality(v_insert_ids)=0 and v_candidates=0 then 'zero_candidates_verified'
    when cardinality(v_insert_ids)=0 then 'zero_new_verified' else 'complete' end;
  v_at:=clock_timestamp();
  v_receipt:=v_prev||jsonb_build_object(
    'verified',v_readback_ok,'result',v_result,'verified_at',v_at,'finalized',p_finish,
    'items',v_entries,'counts',v_counts,'coverage',p_coverage,
    'inserted_ids',to_jsonb(v_insert_ids),'updated_ids',to_jsonb(v_update_ids),'closed_ids',to_jsonb(v_closed_ids));
  update public.ingestion_runs set source_report=jsonb_set(coalesce(source_report,'{}'::jsonb),'{persistence_v2}',v_receipt),
    status=v_status, completed_at=case when p_finish then v_at else null end,
    inserted_count=cardinality(v_insert_ids),updated_count=cardinality(v_update_ids)
    where id=p_run_id;
  return jsonb_build_object('run_id',p_run_id,'status',v_status,'mode',v_prev->>'mode',
    'delivery_day',v_prev->>'delivery_day','verified',v_readback_ok,'result',v_result,
    'counts',v_counts,'verification_errors',(select coalesce(jsonb_agg(e),'[]'::jsonb) from jsonb_array_elements(v_entries) e where e->>'verified'='false'));
end $$;

revoke execute on function public.radar_start_ingestion_v2(text,date) from public,anon,authenticated;
revoke execute on function public.radar_verify_ingestion_v2(uuid,jsonb,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.radar_start_ingestion_v2(text,date) to service_role;
grant execute on function public.radar_verify_ingestion_v2(uuid,jsonb,jsonb,boolean) to service_role;
comment on function public.radar_verify_ingestion_v2(uuid,jsonb,jsonb,boolean) is 'Read-back certificate for incremental Radar collection; existing legacy/manual ingestion_runs remain unchanged; final success requires complete six-lot coverage and verified identities.';
