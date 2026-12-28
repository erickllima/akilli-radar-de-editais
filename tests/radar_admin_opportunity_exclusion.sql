begin;

do $test$
declare actor uuid; k text:='exclusion-test-'||gen_random_uuid()::text; target_url text; alias_url text; oid uuid;r jsonb;
begin
 select user_id into actor from public.admin_users where active limit 1;
 if actor is null then raise exception 'no active test admin'; end if;
 target_url:='https://example.invalid/'||k; alias_url:=target_url||'/alias';
 insert into public.radar_ingestion_queue(url,candidate,status) values(target_url,jsonb_build_object('url',target_url,'source','TEST','institution','Test','key',k),'review');
 insert into public.opportunities(title,institution,theme,interests,resource_type,official_url,deadline,status,source_key,verified_at,evidence_url)
 values('Teste exclusão','Teste','Teste',array['Outros'],'Teste',target_url,now()+interval '1 day','open',k,now(),target_url) returning id into oid;
 update public.radar_ingestion_queue set opportunity_id=oid where radar_ingestion_queue.url=target_url;
 r:=public.radar_admin_exclude(target_url,null,actor);
 if not (r->>'ok')::boolean then raise exception 'exclude failed'; end if;
 if not exists(select 1 from public.opportunities where id=oid and status='revoked' and excluded_by=actor and excluded_at is not null) then raise exception 'catalog not excluded'; end if;
 if not exists(select 1 from public.radar_ingestion_queue q where q.url=target_url and q.status='rejected' and q.excluded_by=actor and q.excluded_at is not null) then raise exception 'queue not excluded'; end if;
 begin update public.opportunities set status='open' where id=oid; raise exception 'ERROR reopened'; exception when others then if SQLERRM<>'opportunity_excluded_by_admin' then raise; end if; end;
 perform public.radar_stage_candidate(jsonb_build_object('url',target_url,'source','TEST','institution','Test','key',k),null,'[]'::jsonb,'recollected');
 if not exists(select 1 from public.radar_ingestion_queue q where q.url=target_url and q.status='rejected' and q.excluded_by=actor) then raise exception 'recollection revived'; end if;
 insert into public.radar_ingestion_queue(url,candidate,status) values(alias_url,jsonb_build_object('url',alias_url,'source','TEST','institution','Test','key',k),'review');
 if not exists(select 1 from public.radar_ingestion_queue q where q.url=alias_url and q.excluded_at is not null and q.status='rejected') then raise exception 'alias resurrected'; end if;
 begin perform public.radar_admin_exclude(target_url,null,gen_random_uuid());raise exception 'nonadmin authorized'; exception when insufficient_privilege then null; end;
 if has_function_privilege('authenticated','public.radar_admin_exclude(text,uuid,uuid)','execute') or has_function_privilege('anon','public.radar_admin_exclude(text,uuid,uuid)','execute') then raise exception 'RPC exposed'; end if;
 r:=public.radar_admin_exclude(null,oid,actor);
 if (r->>'excluded_queue_count')::int<>0 then raise exception 'not idempotent'; end if;
 -- Queue-only target cannot be republished either.
 k:=k||'-queue-only'; target_url:='https://example.invalid/'||k;
 insert into public.radar_ingestion_queue(url,candidate,status) values(target_url,jsonb_build_object('url',target_url,'source','TEST','institution','Test','key',k),'review');
 perform public.radar_admin_exclude(target_url,null,actor);
 begin insert into public.opportunities(title,institution,theme,interests,resource_type,official_url,deadline,status,source_key,verified_at,evidence_url)
 values('Teste fila','Teste','Teste',array['Outros'],'Teste',target_url,now()+interval '1 day','open',k,now(),target_url);
 raise exception 'queue-only published'; exception when others then if SQLERRM<>'opportunity_excluded_by_admin' then raise; end if; end;
end $test$; 
select 'ok 9 assertions' as result;

rollback;
