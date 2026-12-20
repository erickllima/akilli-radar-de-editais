-- Dates remain canonical in old records; absence is not an inferred deadline.
alter table public.opportunities
  alter column deadline drop not null,
  drop constraint opportunities_deadline_precision_check,
  add constraint opportunities_deadline_precision_check check (
    (deadline_precision in ('timestamp','date') and deadline is not null)
    or (deadline_precision in ('rolling','not_indicated') and deadline is null)
  );

alter policy active_catalog on public.opportunities using (((status = 'open'::text) AND (deadline > now() OR (deadline IS NULL AND deadline_precision IN ('rolling','not_indicated'))) AND ((opens_at IS NULL) OR (opens_at <= now())) AND (verified_at IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM subscriptions s
  WHERE ((s.user_id = ( SELECT auth.uid() AS uid)) AND (((s.status = 'trial'::text) AND (s.access_until > now())) OR ((s.status = 'active'::text) AND ((s.access_until IS NULL) OR (s.access_until > now()))))))) AND (EXISTS ( SELECT 1
   FROM profiles p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.interests && opportunities.interests))))));
-- Preserve existing policy semantics for dated records. Do not expand access to undated records without a current subscription.
alter policy extra_project_catalog on public.opportunities using (((status = 'open'::text) AND (deadline > now() OR (deadline IS NULL AND deadline_precision IN ('rolling','not_indicated') AND EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.user_id=(SELECT auth.uid()) AND ((s.status='trial' AND s.access_until>now()) OR (s.status='active' AND (s.access_until IS NULL OR s.access_until>now())))))) AND ((opens_at IS NULL) OR (opens_at <= now())) AND (verified_at IS NOT NULL) AND (EXISTS ( SELECT 1
   FROM radar_projects p
  WHERE ((p.user_id = ( SELECT auth.uid() AS uid)) AND (p.interests && opportunities.interests))))));

CREATE OR REPLACE FUNCTION public.radar_project_scores(p_project_id uuid)
 RETURNS TABLE(opportunity_id uuid, score integer, coverage integer, band text, decision text, reasons text[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with p as (
 select pr.*,case 
 when pr.entity_type in ('Empresa','Microempresa','Empresa de pequeno porte','Empresa de médio ou grande porte','MEI') then 'company'
 when pr.entity_type='Startup' then 'startup'
 when pr.entity_type='ICT / universidade' then 'ict'
 when pr.entity_type='OSC / associação' then 'osc'
 when pr.entity_type='Cooperativa' then 'cooperative'
 when pr.entity_type='Órgão público' then 'public'
 when pr.entity_type='Pessoa física / projeto informal' then 'pf' else null end as kind
 from (
 select pr0.* from public.profiles pr0 where p_project_id is null
 union all
 select x.user_id,x.full_name,x.organization,x.entity_type,x.city,x.uf,x.website,x.image_url,x.interests,x.created_at,x.has_cnpj,x.has_ict_partner,x.accepts_counterpart,x.project_stage,x.main_activity,x.resource_preferences from public.radar_projects x where x.id=p_project_id
 ) pr join public.subscriptions s on s.user_id=pr.user_id
 where pr.user_id=(select auth.uid()) and s.plan='estrategico' and s.status='active' and (s.access_until is null or s.access_until>now())
), checks as (
 select o.id, o.interests,p.interests as user_interests,o.extra_requirements,
 (select count(distinct x)::int from unnest(o.interests) x where x=any(p.interests)) as matches,
 case when p.kind is null or o.proponent_types is null then null when p.kind=any(o.proponent_types) then true when p.kind=any(coalesce(o.partner_types,'{}')) then null else false end as type_ok,
 (p.kind is not null and p.kind=any(coalesce(o.partner_types,'{}')) and not(p.kind=any(coalesce(o.proponent_types,'{}')))) as partner_route,
 case when nullif(trim(p.uf),'') is null then null when o.national_scope is true then true when o.eligible_municipalities is not null and cardinality(o.eligible_municipalities)>0 then case when nullif(trim(p.city),'') is null then null else exists(select 1 from unnest(o.eligible_municipalities) m where lower(translate(trim(m),'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'))=lower(translate(trim(p.city)||'/'||upper(trim(p.uf)),'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'))) end when o.eligible_states is not null and cardinality(o.eligible_states)>0 then upper(trim(p.uf))=any(o.eligible_states) else null end as territory_ok,
 case when o.requires_cnpj is false then true when o.requires_cnpj is true then p.has_cnpj else null end as cnpj_ok,
 case when o.requires_ict is false then true when o.requires_ict is true and p.kind='ict' then true when o.requires_ict is true then p.has_ict_partner else null end as ict_ok,
 case when o.requires_counterpart is false then true when o.requires_counterpart is true then p.accepts_counterpart else null end as counter_ok,
 case when p.project_stage is not null and o.eligible_stages is not null then p.project_stage=any(o.eligible_stages) else null end as stage_ok,
 case when o.deadline is null then 0 when o.deadline>=now()+interval '15 days' then 5 when o.deadline>=now()+interval '7 days' then 3 else 1 end as time_points
 from p cross join public.opportunities o
 where o.status='open' and (o.deadline>now() or (o.deadline is null and o.deadline_precision in ('rolling','not_indicated'))) and (o.opens_at is null or o.opens_at<=now()) and o.verified_at is not null and o.interests && p.interests
), points as (
 select *,
 (round(30.0*matches/greatest(cardinality(interests),1))::int + case when type_ok then 20 else 0 end + case when territory_ok then 10 else 0 end + case when cnpj_ok then 10 else 0 end + case when ict_ok then 10 else 0 end + case when counter_ok then 10 else 0 end + case when stage_ok then 5 else 0 end + time_points) as raw,
 (30 + case when time_points>0 then 5 else 0 end + case when type_ok is not null or partner_route then 20 else 0 end + case when territory_ok is not null then 10 else 0 end + case when cnpj_ok is not null then 10 else 0 end + case when ict_ok is not null then 10 else 0 end + case when counter_ok is not null then 10 else 0 end + case when stage_ok is not null then 5 else 0 end) as cov,
 (type_ok is false or territory_ok is false or cnpj_ok is false or stage_ok is false) as blocked,
 (partner_route or ict_ok is false or counter_ok is false) as conditional
 from checks
), final as (
 select *,case when blocked then least(raw,39) when conditional then least(raw,59) when cov<100 or extra_requirements is not null then least(raw,79) else raw end as final_score
 from points
)
select id,final_score,cov,
 case when final_score>=80 then 'Muito aderente' when final_score>=60 then 'Aderente' when final_score>=40 then 'Adjacente' else 'Baixa prioridade' end,
 case when blocked then 'Incompatibilidade identificada' when conditional then 'Depende de parceria ou adequação' when cov<100 or extra_requirements is not null then 'Requisitos a confirmar' else 'Potencial de candidatura' end,
 array_remove(array[
 'Interesses em comum: '||matches::text,
 case when partner_route then 'Possível participação como parceiro, não como proponente direto.' when type_ok is true then 'Tipo de organização consta entre os proponentes.' when type_ok is false then 'Tipo de organização não consta entre os proponentes estruturados.' else 'Tipo de proponente a confirmar.' end,
 case when territory_ok is true then 'Abrangência territorial compatível.' when territory_ok is false then 'Localidade fora da abrangência cadastrada.' else 'Abrangência territorial a confirmar.' end,
 case when cnpj_ok is false then 'CNPJ exigido e não disponível.' when cnpj_ok is null then 'Condição de CNPJ a confirmar.' end,
 case when ict_ok is false then 'Parceria com ICT necessária e não disponível.' when ict_ok is null then 'Condição de ICT a confirmar.' end,
 case when counter_ok is false then 'Contrapartida financeira não aceita no perfil.' when counter_ok is null then 'Contrapartida financeira a confirmar.' end,
 case when stage_ok is false then 'Estágio do projeto incompatível.' when stage_ok is null then 'Estágio ou maturidade a confirmar.' end,
 case when time_points=1 then 'Prazo curto: avaliar capacidade de submissão.' when time_points=0 then 'Prazo sem data definida: confirme na fonte oficial.' end,
 extra_requirements
 ]::text[],null)
from final order by final_score desc,id;
$function$;

CREATE OR REPLACE FUNCTION public.radar_publish_approved(p_url text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
  if o.status is distinct from 'open' or not coalesce(
       (o.deadline_precision in ('timestamp','date') and o.deadline>now())
       or (o.deadline_precision in ('rolling','not_indicated') and o.deadline is null),false)
     or (o.opens_at is not null and o.opens_at>now())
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
end; $function$;

CREATE OR REPLACE FUNCTION public.radar_stage_candidate(p_candidate jsonb, p_payload jsonb DEFAULT NULL::jsonb, p_evidence jsonb DEFAULT '[]'::jsonb, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
    if not coalesce(
       ((p_payload->>'deadline_precision' in ('date','timestamp')) and p_payload->>'deadline' is not null)
       or ((p_payload->>'deadline_precision' in ('rolling','not_indicated')) and p_payload->>'deadline' is null),false) then
      raise exception 'Invalid deadline mode or date';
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
end; $function$;

CREATE OR REPLACE FUNCTION public.radar_strategic_scores()
 RETURNS TABLE(opportunity_id uuid, score integer, coverage integer, band text, decision text, reasons text[])
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with p as (
 select pr.*,case 
 when pr.entity_type in ('Empresa','Microempresa','Empresa de pequeno porte','Empresa de médio ou grande porte','MEI') then 'company'
 when pr.entity_type='Startup' then 'startup'
 when pr.entity_type='ICT / universidade' then 'ict'
 when pr.entity_type='OSC / associação' then 'osc'
 when pr.entity_type='Cooperativa' then 'cooperative'
 when pr.entity_type='Órgão público' then 'public'
 when pr.entity_type='Pessoa física / projeto informal' then 'pf' else null end as kind
 from public.profiles pr join public.subscriptions s on s.user_id=pr.user_id
 where pr.user_id=(select auth.uid()) and s.plan='estrategico' and s.status='active' and s.access_until>now()
), checks as (
 select o.id, o.interests,p.interests as user_interests,o.extra_requirements,
 (select count(distinct x)::int from unnest(o.interests) x where x=any(p.interests)) as matches,
 case when p.kind is null or o.proponent_types is null then null when p.kind=any(o.proponent_types) then true when p.kind=any(coalesce(o.partner_types,'{}')) then null else false end as type_ok,
 (p.kind is not null and p.kind=any(coalesce(o.partner_types,'{}')) and not(p.kind=any(coalesce(o.proponent_types,'{}')))) as partner_route,
 case when nullif(trim(p.uf),'') is null then null when o.national_scope is true then true when o.eligible_municipalities is not null and cardinality(o.eligible_municipalities)>0 then case when nullif(trim(p.city),'') is null then null else exists(select 1 from unnest(o.eligible_municipalities) m where lower(translate(trim(m),'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'))=lower(translate(trim(p.city)||'/'||upper(trim(p.uf)),'áàâãäéèêëíìîïóòôõöúùûüçÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇ','aaaaaeeeeiiiiooooouuuucAAAAAEEEEIIIIOOOOOUUUUC'))) end when o.eligible_states is not null and cardinality(o.eligible_states)>0 then upper(trim(p.uf))=any(o.eligible_states) else null end as territory_ok,
 case when o.requires_cnpj is false then true when o.requires_cnpj is true then p.has_cnpj else null end as cnpj_ok,
 case when o.requires_ict is false then true when o.requires_ict is true and p.kind='ict' then true when o.requires_ict is true then p.has_ict_partner else null end as ict_ok,
 case when o.requires_counterpart is false then true when o.requires_counterpart is true then p.accepts_counterpart else null end as counter_ok,
 case when p.project_stage is not null and o.eligible_stages is not null then p.project_stage=any(o.eligible_stages) else null end as stage_ok,
 case when o.deadline is null then 0 when o.deadline>=now()+interval '15 days' then 5 when o.deadline>=now()+interval '7 days' then 3 else 1 end as time_points
 from p cross join public.opportunities o
 where o.status='open' and (o.deadline>now() or (o.deadline is null and o.deadline_precision in ('rolling','not_indicated'))) and (o.opens_at is null or o.opens_at<=now()) and o.verified_at is not null and o.interests && p.interests
), points as (
 select *,
 (round(30.0*matches/greatest(cardinality(interests),1))::int + case when type_ok then 20 else 0 end + case when territory_ok then 10 else 0 end + case when cnpj_ok then 10 else 0 end + case when ict_ok then 10 else 0 end + case when counter_ok then 10 else 0 end + case when stage_ok then 5 else 0 end + time_points) as raw,
 (30 + case when time_points>0 then 5 else 0 end + case when type_ok is not null or partner_route then 20 else 0 end + case when territory_ok is not null then 10 else 0 end + case when cnpj_ok is not null then 10 else 0 end + case when ict_ok is not null then 10 else 0 end + case when counter_ok is not null then 10 else 0 end + case when stage_ok is not null then 5 else 0 end) as cov,
 (type_ok is false or territory_ok is false or cnpj_ok is false or stage_ok is false) as blocked,
 (partner_route or ict_ok is false or counter_ok is false) as conditional
 from checks
), final as (
 select *,case when blocked then least(raw,39) when conditional then least(raw,59) when cov<100 or extra_requirements is not null then least(raw,79) else raw end as final_score
 from points
)
select id,final_score,cov,
 case when final_score>=80 then 'Muito aderente' when final_score>=60 then 'Aderente' when final_score>=40 then 'Adjacente' else 'Baixa prioridade' end,
 case when blocked then 'Incompatibilidade identificada' when conditional then 'Depende de parceria ou adequação' when cov<100 or extra_requirements is not null then 'Requisitos a confirmar' else 'Potencial de candidatura' end,
 array_remove(array[
 'Interesses em comum: '||matches::text,
 case when partner_route then 'Possível participação como parceiro, não como proponente direto.' when type_ok is true then 'Tipo de organização consta entre os proponentes.' when type_ok is false then 'Tipo de organização não consta entre os proponentes estruturados.' else 'Tipo de proponente a confirmar.' end,
 case when territory_ok is true then 'Abrangência territorial compatível.' when territory_ok is false then 'Localidade fora da abrangência cadastrada.' else 'Abrangência territorial a confirmar.' end,
 case when cnpj_ok is false then 'CNPJ exigido e não disponível.' when cnpj_ok is null then 'Condição de CNPJ a confirmar.' end,
 case when ict_ok is false then 'Parceria com ICT necessária e não disponível.' when ict_ok is null then 'Condição de ICT a confirmar.' end,
 case when counter_ok is false then 'Contrapartida financeira não aceita no perfil.' when counter_ok is null then 'Contrapartida financeira a confirmar.' end,
 case when stage_ok is false then 'Estágio do projeto incompatível.' when stage_ok is null then 'Estágio ou maturidade a confirmar.' end,
 case when time_points=1 then 'Prazo curto: avaliar capacidade de submissão.' when time_points=0 then 'Prazo sem data definida: confirme na fonte oficial.' end,
 extra_requirements
 ]::text[],null)
from final order by final_score desc,id;
$function$;
