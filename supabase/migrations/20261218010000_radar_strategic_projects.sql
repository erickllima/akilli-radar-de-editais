create table public.radar_projects (
 like public.profiles including defaults including constraints,
 id uuid primary key default gen_random_uuid(),
 foreign key(user_id) references public.profiles(user_id) on delete cascade,
 check (length(btrim(organization))>0 and cardinality(interests)>0)
);
create unique index radar_project_names on public.radar_projects(user_id,lower(btrim(organization)));
create table public.radar_project_saved (
 project_id uuid references public.radar_projects(id) on delete cascade,
 opportunity_id uuid references public.opportunities(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(project_id,opportunity_id)
);
alter table public.radar_projects enable row level security;
alter table public.radar_project_saved enable row level security;
revoke all on public.radar_projects,public.radar_project_saved from public,anon,authenticated;
grant select,insert,update on public.radar_projects to authenticated;
grant select,insert,delete on public.radar_project_saved to authenticated;
create policy own_active_projects on public.radar_projects for all to authenticated
 using(user_id=(select auth.uid()) and exists(select 1 from public.subscriptions s where s.user_id=(select auth.uid()) and s.plan='estrategico' and s.status='active' and (s.access_until is null or s.access_until>now())));
create policy own_project_saves on public.radar_project_saved for all to authenticated
 using(exists(select 1 from public.radar_projects p where p.id=project_id))
 with check(exists(select 1 from public.radar_projects p join public.opportunities o on o.interests && p.interests where p.id=project_id and o.id=opportunity_id));
create policy extra_project_catalog on public.opportunities for select to authenticated
 using(status='open' and deadline>now() and (opens_at is null or opens_at<=now()) and verified_at is not null and exists(select 1 from public.radar_projects p where p.user_id=(select auth.uid()) and p.interests && opportunities.interests));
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
 case when o.deadline>=now()+interval '15 days' then 5 when o.deadline>=now()+interval '7 days' then 3 else 1 end as time_points
 from p cross join public.opportunities o
 where o.status='open' and o.deadline>now() and (o.opens_at is null or o.opens_at<=now()) and o.verified_at is not null and o.interests && p.interests
), points as (
 select *,
 (round(30.0*matches/greatest(cardinality(interests),1))::int + case when type_ok then 20 else 0 end + case when territory_ok then 10 else 0 end + case when cnpj_ok then 10 else 0 end + case when ict_ok then 10 else 0 end + case when counter_ok then 10 else 0 end + case when stage_ok then 5 else 0 end + time_points) as raw,
 (35 + case when type_ok is not null or partner_route then 20 else 0 end + case when territory_ok is not null then 10 else 0 end + case when cnpj_ok is not null then 10 else 0 end + case when ict_ok is not null then 10 else 0 end + case when counter_ok is not null then 10 else 0 end + case when stage_ok is not null then 5 else 0 end) as cov,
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
 case when time_points=1 then 'Prazo curto: avaliar capacidade de submissão.' end,
 extra_requirements
 ]::text[],null)
from final order by final_score desc,id;
$function$;
revoke all on function public.radar_project_scores(uuid) from public,anon;
grant execute on function public.radar_project_scores(uuid) to authenticated;