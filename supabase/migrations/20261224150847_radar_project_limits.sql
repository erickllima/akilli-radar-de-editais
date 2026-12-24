set local lock_timeout='5s';
-- The profile is the first project; only extras live in radar_projects.
create table private.radar_project_quota_guard (
 user_id uuid primary key references public.profiles(user_id) on delete cascade,
 revision bigint not null default 1
);
alter table private.radar_project_quota_guard enable row level security;
revoke all on private.radar_project_quota_guard from public, anon, authenticated;

-- Mirrors the verified admin_users lookup used by the radar-admin Edge Function.
create function public.radar_project_is_admin() returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.admin_users a where a.user_id=(select auth.uid()) and a.active is true);
$$;
revoke all on function public.radar_project_is_admin() from public, anon, authenticated;
grant execute on function public.radar_project_is_admin() to authenticated;

create function private.radar_extra_project_limit(p_user_id uuid) returns integer
language sql stable set search_path='' as $$
 select case
   when exists(select 1 from public.admin_users where user_id=p_user_id and active is true) then null::integer
   when exists(select 1 from public.subscriptions where user_id=p_user_id and plan='estrategico' and status='active' and (access_until is null or access_until>now())) then 4
   else 0 end;
$$;
revoke all on function private.radar_extra_project_limit(uuid) from public, anon, authenticated;

create function public.radar_project_capacity() returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 v_user uuid := auth.uid();
 v_extras integer;
 v_total bigint;
begin
 if v_user is null then raise insufficient_privilege using message='forbidden'; end if;
 v_extras:=private.radar_extra_project_limit(v_user);
 v_total:=case when exists(select 1 from public.profiles where user_id=v_user) then 1 else 0 end;
 if v_extras is distinct from 0 then
   v_total:=v_total+(select count(*) from public.radar_projects where user_id=v_user);
 end if;
 return jsonb_build_object('admin',v_extras is null,'limit',v_extras+1,'count',v_total);
end;
$$;
revoke all on function public.radar_project_capacity() from public, anon, authenticated;
grant execute on function public.radar_project_capacity() to authenticated;

create function private.enforce_radar_project_quota() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 v_extras integer;
 v_count bigint;
begin
 if tg_op='UPDATE' and new.user_id=old.user_id then return new; end if;
 if (select auth.uid()) is not null and new.user_id is distinct from (select auth.uid()) then
   raise insufficient_privilege using message='radar_project_owner_required';
 end if;
 v_extras:=private.radar_extra_project_limit(new.user_id);
 if v_extras is null then return new; end if;
 if v_extras=0 then raise check_violation using message='radar_project_limit_essencial'; end if;
 -- A per-account row write serializes concurrent inserts and forces safe retry under repeatable read.
 insert into private.radar_project_quota_guard as g(user_id) values(new.user_id)
 on conflict(user_id) do update set revision=g.revision+1;
 select count(*) into v_count from public.radar_projects where user_id=new.user_id;
 if v_count>=v_extras then raise check_violation using message='radar_project_limit_estrategico'; end if;
 return new;
end;
$$;
revoke all on function private.enforce_radar_project_quota() from public, anon, authenticated;
create trigger radar_project_quota_before_insert
 before insert or update of user_id on public.radar_projects
 for each row execute function private.enforce_radar_project_quota();

-- Keep the previous ownership, paid access, and visibility semantics for subscribers.
alter policy own_active_projects on public.radar_projects using (
  user_id=(select auth.uid()) and (
    (select public.radar_project_is_admin()) or exists (
      select 1 from public.subscriptions s where s.user_id=(select auth.uid()) and s.plan='estrategico' and s.status='active' and (s.access_until is null or s.access_until>now())
    )
  )
) with check (
  user_id=(select auth.uid()) and (
    (select public.radar_project_is_admin()) or exists (
      select 1 from public.subscriptions s where s.user_id=(select auth.uid()) and s.plan='estrategico' and s.status='active' and (s.access_until is null or s.access_until>now())
    )
  )
);
-- Admin follows the same project interest filter; no access to another profile's projects.
alter policy active_catalog on public.opportunities using(
 status='open' and (deadline>now() or (deadline is null and deadline_precision in ('rolling','not_indicated')))
 and (opens_at is null or opens_at<=now()) and verified_at is not null
 and ((select public.radar_project_is_admin()) or exists(
  select 1 from public.subscriptions s where s.user_id=(select auth.uid()) and
  ((s.status='trial' and s.access_until>now()) or (s.status='active' and (s.access_until is null or s.access_until>now())))
 ))
 and exists(select 1 from public.profiles p where p.user_id=(select auth.uid()) and p.interests && opportunities.interests)
);
alter policy extra_project_catalog on public.opportunities using(
 status='open' and (deadline>now() or (deadline is null and deadline_precision in ('rolling','not_indicated')))
 and (opens_at is null or opens_at<=now()) and verified_at is not null
 and ((select public.radar_project_is_admin()) or exists(
  select 1 from public.subscriptions s where s.user_id=(select auth.uid()) and s.plan='estrategico' and s.status='active' and (s.access_until is null or s.access_until>now())
 ))
 and exists(select 1 from public.radar_projects p where p.user_id=(select auth.uid()) and p.interests && opportunities.interests)
);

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
 ) pr left join public.subscriptions s on s.user_id=pr.user_id
 where pr.user_id=(select auth.uid()) and ((select public.radar_project_is_admin()) or (s.plan='estrategico' and s.status='active' and (s.access_until is null or s.access_until>now())))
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
