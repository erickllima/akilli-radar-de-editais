-- Exclusion is reversible at the database level: preserve sources, linked records and audit.
alter table public.radar_ingestion_queue add column if not exists excluded_at timestamptz, add column if not exists excluded_by uuid;
alter table public.opportunities add column if not exists excluded_at timestamptz, add column if not exists excluded_by uuid;

create or replace function public.radar_guard_excluded_queue() returns trigger
language plpgsql security invoker set search_path='' as $$
declare prior public.radar_ingestion_queue%rowtype; k text;
begin
 if TG_OP='UPDATE' and OLD.excluded_at is not null then
   -- Re-discovery is recorded, but never changes the exclusion or its original audit.
   NEW:=OLD;
   NEW.last_seen_at:=clock_timestamp();
   return NEW;
 end if;
 if NEW.excluded_at is not null then return NEW; end if;
 k:=coalesce(NEW.payload->>'source_key',NEW.candidate->>'key',NEW.candidate->>'source_key');
 select q.* into prior from public.radar_ingestion_queue q where q.excluded_at is not null and
  (q.url=NEW.url or (k is not null and coalesce(q.payload->>'source_key',q.candidate->>'key',q.candidate->>'source_key')=k))
  order by q.excluded_at limit 1;
 if found then
   NEW.status:='rejected'; NEW.reason:='Excluído pelo administrador; mesma identidade da oportunidade excluída.';
   NEW.excluded_at:=prior.excluded_at; NEW.excluded_by:=prior.excluded_by;
   NEW.admin_action_by:=prior.excluded_by; NEW.admin_action_at:=prior.excluded_at;
 end if;
 return NEW;
end $$;
revoke all on function public.radar_guard_excluded_queue() from public,anon,authenticated;
drop trigger if exists radar_guard_excluded_queue on public.radar_ingestion_queue;
create trigger radar_guard_excluded_queue before insert or update on public.radar_ingestion_queue
for each row execute function public.radar_guard_excluded_queue();

create or replace function public.radar_guard_excluded_opportunity() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if TG_OP='UPDATE' and OLD.excluded_at is not null then
   raise exception 'opportunity_excluded_by_admin' using errcode='P0001';
 end if;
 if NEW.excluded_at is not null and NEW.status='revoked' then return NEW; end if;
 if exists(select 1 from public.radar_ingestion_queue q where q.excluded_at is not null
   and (q.url=NEW.official_url or q.opportunity_id=NEW.id
   or coalesce(q.payload->>'source_key',q.candidate->>'key',q.candidate->>'source_key')=NEW.source_key)) then
   raise exception 'opportunity_excluded_by_admin' using errcode='P0001';
 end if;
 return NEW;
end $$;
revoke all on function public.radar_guard_excluded_opportunity() from public,anon,authenticated;
drop trigger if exists radar_guard_excluded_opportunity on public.opportunities;
create trigger radar_guard_excluded_opportunity before insert or update on public.opportunities
for each row execute function public.radar_guard_excluded_opportunity();

create or replace function public.radar_admin_exclude(p_url text,p_id uuid,p_actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.radar_ingestion_queue%rowtype; o public.opportunities%rowtype;
 k text; target_id uuid; matches int; n int:=0; moment timestamptz:=clock_timestamp();
begin
 if not exists(select 1 from public.admin_users a where a.user_id=p_actor and a.active) then
   raise exception 'forbidden' using errcode='42501';
 end if;
 if (p_url is null)=(p_id is null) then raise exception 'invalid_exclusion_target'; end if;
 perform pg_advisory_xact_lock(731095,15);
 if p_url is not null then
   select * into r from public.radar_ingestion_queue where url=p_url for update;
   if not found then raise exception 'candidate_not_found'; end if;
   k:=coalesce(r.payload->>'source_key',r.candidate->>'key',r.candidate->>'source_key');
   select count(*) into matches from public.opportunities
    where id=r.opportunity_id or official_url=r.url or (k is not null and source_key=k);
   if matches>1 then raise exception 'ambiguous_exclusion_target'; end if;
   select * into o from public.opportunities where id=r.opportunity_id or official_url=r.url or (k is not null and source_key=k) for update;
 else
   select * into o from public.opportunities where id=p_id for update;
   if not found then raise exception 'opportunity_not_found'; end if;
 end if;
 target_id:=o.id; k:=coalesce(o.source_key,k);
 if target_id is not null and o.excluded_at is null then
   update public.opportunities set status='revoked',excluded_at=moment,excluded_by=p_actor where id=target_id;
 end if;
 update public.radar_ingestion_queue q set status='rejected',
   reason=concat('Excluído pelo administrador.',case when nullif(q.reason,'') is not null then ' Motivo anterior: '||q.reason else '' end),
   excluded_at=moment,excluded_by=p_actor,admin_action_by=p_actor,admin_action_at=moment
 where q.excluded_at is null and (q.url=p_url or
   (target_id is not null and (q.opportunity_id=target_id or q.url=o.official_url)) or
   (k is not null and coalesce(q.payload->>'source_key',q.candidate->>'key',q.candidate->>'source_key')=k));
 get diagnostics n=row_count;
 return jsonb_build_object('ok',true,'opportunity_id',target_id,'excluded_queue_count',n);
end $$;
revoke all on function public.radar_admin_exclude(text,uuid,uuid) from public,anon,authenticated;
grant execute on function public.radar_admin_exclude(text,uuid,uuid) to service_role;
