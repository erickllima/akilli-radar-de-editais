CREATE OR REPLACE FUNCTION public.radar_actions_commit_v1(p_run uuid, p_candidate jsonb, p_row jsonb, p_decision text, p_reason text, p_evidence jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare r public.ingestion_runs%rowtype; q public.radar_ingestion_queue%rowtype;
 o public.opportunities%rowtype; incoming public.opportunities%rowtype;
 u text:=p_candidate->>'url'; k text:=coalesce(p_row->>'source_key',p_candidate->>'key');
 item jsonb; outcome text; why text:=p_reason; n integer; tg boolean;
 ts timestamptz:=clock_timestamp(); d date:=(ts at time zone 'America/Recife')::date;
begin
 if u is null or u not like 'https://%' or p_decision not in ('open','review','rejected')
 or nullif(p_candidate->>'institution','') is null or jsonb_typeof(p_evidence)<>'array' then raise exception 'Invalid candidate'; end if;
 tg:=coalesce(p_candidate->>'source'='transferegov' AND u ~ '^https://api-publica[.]transferegov[.]gestao[.]gov[.]br/discricionarias/todos-programas[?]id_programa=[0-9]+$' AND k=('transferegov-'||split_part(u,'=',2)),false);
 if p_candidate->>'source'='transferegov' and not tg then raise exception 'Invalid TransfereGov program identity'; end if;
 perform pg_advisory_xact_lock(731095,15);
 select * into r from public.ingestion_runs where id=p_run for update;
 if not found or r.status<>'running' or r.completed_at is not null or r.source_report->>'runner' is distinct from 'github-actions-v1'
 or r.source_report#>>'{persistence_v2,delivery_day}'<>d::text then raise exception 'Wrong daily run'; end if;
 item:=r.source_report->'actions_items'->u;
 if item is not null then return item; end if;
 lock table public.opportunities in share row exclusive mode;
 select * into q from public.radar_ingestion_queue where url=u for update;
 select count(*) into n from public.opportunities x where x.source_key=k or x.official_url=u or (tg and x.evidence_url=u) or x.id=q.opportunity_id
 or (p_row is not null and lower(btrim(x.title))=lower(btrim(p_row->>'title')) and lower(btrim(x.institution))=lower(btrim(p_row->>'institution')));
 if n=1 then
 select * into o from public.opportunities x where x.source_key=k or x.official_url=u or (tg and x.evidence_url=u) or x.id=q.opportunity_id
 or (p_row is not null and lower(btrim(x.title))=lower(btrim(p_row->>'title')) and lower(btrim(x.institution))=lower(btrim(p_row->>'institution')));
 end if;
 if q.excluded_at is not null or o.excluded_at is not null then
   if q.url is not null and q.excluded_at is not null then
     update public.radar_ingestion_queue set last_seen_at=ts where url=u;
   else
     insert into public.radar_ingestion_queue(url,candidate,status,reason,last_seen_at) values(u,p_candidate,'rejected','Identidade excluída administrativamente',ts)
       on conflict(url) do update set status='rejected',reason='Identidade excluída administrativamente',last_seen_at=ts;
   end if;
   outcome:='rejected';
 elsif n=1 and (q.status='published' or p_decision='open' and jsonb_array_length(p_evidence)>0) then
   -- Preserve curated metadata. The only changes are exact PNCP status/opening/deadline
   -- from matching ID; never reopen closed/revoked/suspended records.
   if p_decision='open' and p_candidate->>'source'='pncp' and o.source_key=k and o.status in ('open','scheduled') then
     incoming:=jsonb_populate_record(null::public.opportunities,p_row);
     if incoming.opens_at<=ts and incoming.deadline>ts and incoming.evidence_url like 'https://pncp.gov.br/api/consulta/v1/%' then
       update public.opportunities set status='open',opens_at=incoming.opens_at,deadline=incoming.deadline,
       deadline_precision=incoming.deadline_precision,evidence_url=incoming.evidence_url,verified_at=ts where id=o.id returning * into o;
       outcome:='updated';
     end if;
   end if;
   outcome:=coalesce(outcome,'duplicate');
   if r.source_report#>array['persistence_v2','baseline',o.source_key] is null then
       if o.created_at>=r.started_at and o.status='open' then outcome:='inserted'; else raise exception 'Catalog identity changed outside this run'; end if;
   end if;
   insert into public.radar_ingestion_queue(url,candidate,payload,evidence,status,validated_at,approved_at,published_at,opportunity_id,last_seen_at)
   values(u,p_candidate,to_jsonb(o),case when jsonb_array_length(p_evidence)>0 then p_evidence else jsonb_build_array(jsonb_build_object('source',o.evidence_url,'existing_catalog',o.id)) end,'published',ts,ts,ts,o.id,ts)
   on conflict(url) do update set last_seen_at=ts, candidate=radar_ingestion_queue.candidate||p_candidate,
    status='published',opportunity_id=o.id,payload=coalesce(radar_ingestion_queue.payload,to_jsonb(o)),
    evidence=case when jsonb_array_length(radar_ingestion_queue.evidence)>0 then radar_ingestion_queue.evidence else excluded.evidence end,
    validated_at=coalesce(radar_ingestion_queue.validated_at,ts),approved_at=coalesce(radar_ingestion_queue.approved_at,ts),published_at=coalesce(radar_ingestion_queue.published_at,ts);
 elsif n=0 and p_decision='open' and p_row is not null and jsonb_array_length(p_evidence)>0 and public.radar_daily_remaining()>0 then
   incoming:=jsonb_populate_record(null::public.opportunities,p_row);
   if incoming.status='open' and incoming.source_key is not null and incoming.title is not null
   and incoming.institution is not null and incoming.theme is not null and incoming.resource_type is not null
   and cardinality(incoming.interests)>0 and incoming.deadline>ts
   and (incoming.opens_at is null or incoming.opens_at<=ts) and incoming.deadline_precision in ('date','timestamp')
   and incoming.evidence_url like 'https://%' and ((not tg and incoming.official_url=u) or (tg and incoming.official_url='' and incoming.evidence_url=u and incoming.source_key=k)) then
     insert into public.opportunities(title,institution,theme,interests,amount,amount_scope,resource_type,counterpart,official_url,application_url,summary,eligibility,ict_requirement,geography,opens_at,deadline,status,verified_at,source_key,evidence_url,created_at,deadline_precision,proponent_types,partner_types,eligible_states,national_scope,requires_cnpj,requires_ict,requires_counterpart,eligible_stages,extra_requirements,territorial_scope,eligible_municipalities)
     values(incoming.title,incoming.institution,incoming.theme,incoming.interests,incoming.amount,incoming.amount_scope,incoming.resource_type,incoming.counterpart,incoming.official_url,incoming.application_url,incoming.summary,incoming.eligibility,incoming.ict_requirement,incoming.geography,incoming.opens_at,incoming.deadline,'open',ts,incoming.source_key,incoming.evidence_url,ts,incoming.deadline_precision,incoming.proponent_types,incoming.partner_types,incoming.eligible_states,incoming.national_scope,incoming.requires_cnpj,incoming.requires_ict,incoming.requires_counterpart,incoming.eligible_stages,incoming.extra_requirements,incoming.territorial_scope,incoming.eligible_municipalities)
     returning * into o;
     insert into public.radar_delivery_days(delivery_day,inserted_count) values(d,1) on conflict(delivery_day) do update set inserted_count=radar_delivery_days.inserted_count+1;
     insert into public.radar_ingestion_queue(url,candidate,payload,evidence,status,validated_at,approved_at,published_at,opportunity_id,last_seen_at)
     values(u,p_candidate,to_jsonb(o),p_evidence,'published',ts,ts,ts,o.id,ts)
     on conflict(url) do update set candidate=radar_ingestion_queue.candidate||p_candidate,payload=excluded.payload,evidence=excluded.evidence,
       status='published',validated_at=ts,approved_at=ts,published_at=ts,opportunity_id=o.id,last_seen_at=ts,reason=null;
     outcome:='inserted';
   end if;
 end if;
 if outcome is null then
   outcome:=case when p_decision='rejected' and n=0 then 'rejected' else 'review' end;
   why:=coalesce(why,case when n>1 then 'Identidade ambígua' when public.radar_daily_remaining()=0 then 'Quota diária; revalidar amanhã' else 'Validação pendente' end);
   if q.status='published' then raise exception 'Published identity must not be downgraded'; end if;
   insert into public.radar_ingestion_queue(url,candidate,payload,evidence,status,reason,last_seen_at)
     values(u,p_candidate,p_row,p_evidence,outcome,why,ts)
   on conflict(url) do update set candidate=radar_ingestion_queue.candidate||p_candidate,
     payload=coalesce(excluded.payload,radar_ingestion_queue.payload),
     evidence=case when jsonb_array_length(excluded.evidence)>0 then excluded.evidence else radar_ingestion_queue.evidence end,
     status=outcome,reason=why,last_seen_at=ts;
 end if;
 item:=jsonb_build_object('url',u,'source_key',case when outcome in ('inserted','updated','duplicate') then o.source_key else null end,
 'outcome',outcome,'expected',case when outcome in ('inserted','updated','duplicate') then jsonb_build_object('status',o.status,'deadline',o.deadline,'deadline_precision',o.deadline_precision,'evidence_url',o.evidence_url) else null end);
 update public.ingestion_runs set source_report=jsonb_set(source_report,'{actions_items}',coalesce(source_report->'actions_items','{}'::jsonb)||jsonb_build_object(u,item)) where id=p_run;
 return item;
end $function$
;

