-- SQL regression: all synthetic fixture and quota writes roll back. Run on staging or SQL console.
do $test$
declare run uuid; r jsonb; c jsonb; u text:='https://example.invalid/radar-receipt-fixture'; k text:='__radar_receipt_fixture_20261228'; oid uuid; deadline timestamptz:=clock_timestamp()+interval '10 days'; expected jsonb; m jsonb; test_count int:=0; old_status text;
begin
  select jsonb_object_agg(i::text,jsonb_build_object('status','complete','sources',jsonb_build_array(jsonb_build_object('name','fixture','status','complete')))) into c from generate_series(1,6) i;
  begin
    -- Missing write must fail, despite claimed insertion and complete coverage.
    run:=public.radar_start_ingestion_v2('recovery',(now() at time zone 'America/Recife')::date);
    r:=public.radar_verify_ingestion_v2(run,jsonb_build_array(jsonb_build_object('url',u,'source_key',k,'outcome','inserted','expected','{}'::jsonb)),c,true);
    if r->>'status'<>'failed' or (r#>>'{counts,inserted}')::int<>0 then raise exception 'fixture false insertion: %',r; end if; test_count:=test_count+1;
    -- No search, no writes is failure, not legitimate zero.
    run:=public.radar_start_ingestion_v2('recovery',(now() at time zone 'America/Recife')::date);
    r:=public.radar_verify_ingestion_v2(run,'[]','{}',true);
    if r->>'status'<>'failed' then raise exception 'fixture no coverage: %',r; end if; test_count:=test_count+1;
    -- Complete verified coverage with legitimately zero results.
    run:=public.radar_start_ingestion_v2('daily',(now() at time zone 'America/Recife')::date);
    r:=public.radar_verify_ingestion_v2(run,'[]',c,true);
    if r->>'status'<>'success' or r->>'result'<>'zero_candidates_verified' then raise exception 'fixture legitimate zero: %',r; end if; test_count:=test_count+1;
    -- An observed candidate missing from the manifest cannot pass.
    run:=public.radar_start_ingestion_v2('recovery',(now() at time zone 'America/Recife')::date);
    insert into public.radar_ingestion_queue(url,candidate,status,reason,first_seen_at,last_seen_at) values(u,'{}','rejected','fixture',clock_timestamp(),clock_timestamp());
    r:=public.radar_verify_ingestion_v2(run,'[]',c,true);
    if r->>'status'<>'failed' or (r#>>'{counts,unmanifested_queue}')::int<>1 then raise exception 'fixture missing manifest: %',r; end if; test_count:=test_count+1;
    -- Rejected candidate actually exists, fresh and with objective reason.
    run:=public.radar_start_ingestion_v2('recovery',(now() at time zone 'America/Recife')::date);
    update public.radar_ingestion_queue set last_seen_at=clock_timestamp() where url=u;
    m:=jsonb_build_array(jsonb_build_object('url',u,'outcome','rejected'));
    r:=public.radar_verify_ingestion_v2(run,m,c,false);
    if r->>'status'<>'running' or (r#>>'{counts,rejected}')::int<>1 then raise exception 'fixture checkpoint rejection: %',r; end if; test_count:=test_count+1;
    begin 
      perform public.radar_verify_ingestion_v2(run,'[]',c,true);
      raise exception 'fixture cumulative omission accepted' using errcode='P7778';
    exception when raise_exception then
      if sqlerrm not like 'manifest omitted%' then raise; end if;
    end; test_count:=test_count+1;
    r:=public.radar_verify_ingestion_v2(run,m,c,true);
    if r->>'status'<>'success' or r->>'result'<>'zero_new_verified' then raise exception 'fixture legitimate rejection: %',r; end if; test_count:=test_count+1;
    -- Insert a fixture catalog row inside rollback-only subtransaction.
    run:=public.radar_start_ingestion_v2('recovery',(now() at time zone 'America/Recife')::date);
    insert into public.opportunities(title,institution,theme,interests,resource_type,official_url,status,source_key,evidence_url,deadline,deadline_precision,created_at,verified_at)
    values('Receipt test','Fixture','Fixture',array['Outros'],'Fixture',u,'open',k,u,deadline,'timestamp',clock_timestamp(),clock_timestamp()) returning id into oid;
    update public.radar_ingestion_queue set status='published',reason=null,opportunity_id=oid,payload='{}',evidence=jsonb_build_array(u),validated_at=clock_timestamp(),approved_at=clock_timestamp(),published_at=clock_timestamp(),last_seen_at=clock_timestamp() where url=u;
    expected:=jsonb_build_object('status','open','deadline',deadline,'deadline_precision','timestamp','evidence_url',u);
    m:=jsonb_build_array(jsonb_build_object('url',u,'source_key',k,'outcome','inserted','expected',expected));
    r:=public.radar_verify_ingestion_v2(run,m,c,true);
    if r->>'status'<>'success' or (r#>>'{counts,inserted}')::int<>1 then raise exception 'fixture valid insertion: %',r; end if; test_count:=test_count+1;
    -- Existing row + fresh queue link counts as duplicate, not insertion.
    run:=public.radar_start_ingestion_v2('recovery',(now() at time zone 'America/Recife')::date);
    update public.radar_ingestion_queue set last_seen_at=clock_timestamp() where url=u;
    m:=jsonb_build_array(jsonb_build_object('url',u,'source_key',k,'outcome','duplicate'));
    r:=public.radar_verify_ingestion_v2(run,m,c,true);
    if r->>'status'<>'success' or (r#>>'{counts,duplicates}')::int<>1 or (r#>>'{counts,inserted}')::int<>0 then raise exception 'fixture duplicate: %',r; end if; test_count:=test_count+1;
    -- Expected field mismatch fails even if SQL wrote a row.
    run:=public.radar_start_ingestion_v2('recovery',(now() at time zone 'America/Recife')::date);
    update public.opportunities set deadline=opportunities.deadline+interval '1 day',verified_at=clock_timestamp() where source_key=k;
    update public.radar_ingestion_queue set last_seen_at=clock_timestamp() where url=u;
    m:=jsonb_build_array(jsonb_build_object('url',u,'source_key',k,'outcome','updated','expected',expected));
    r:=public.radar_verify_ingestion_v2(run,m,c,false);
    if r->>'verified'<>'false' then raise exception 'fixture expected mismatch: %',r; end if; test_count:=test_count+1;
    expected:=expected||jsonb_build_object('deadline',deadline+interval '1 day');
    m:=jsonb_build_array(jsonb_build_object('url',u,'source_key',k,'outcome','updated','expected',expected));
    r:=public.radar_verify_ingestion_v2(run,m,jsonb_build_object('1',c->'1'),true);
    if r->>'status'<>'partial' or (r#>>'{counts,updated}')::int<>1 then raise exception 'fixture partial valid update: %',r; end if; test_count:=test_count+1;
    if test_count<>11 then raise exception 'fixture count mismatch %',test_count; end if;
    raise exception 'rollback successful fixtures' using errcode='P7777';
  exception when sqlstate 'P7777' then
    null; -- All writes and quota effects in this subtransaction are rolled back.
  end;
  if exists(select 1 from public.opportunities where source_key=k) or exists(select 1 from public.radar_ingestion_queue where url=u) then raise exception 'fixture rollback failed'; end if;
end $test$;