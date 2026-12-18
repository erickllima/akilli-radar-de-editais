create function public.radar_admin_feedback()
returns table (full_name text, organization text, response jsonb)
language plpgsql stable security definer set search_path = ''
as $$
begin
 if not exists (select 1 from public.admin_users a where a.user_id=auth.uid() and a.active is true) then
   raise insufficient_privilege using message='forbidden';
 end if;
 return query
 select p.full_name::text, p.organization::text, to_jsonb(f)
 from public.beta_feedback f left join public.profiles p on p.user_id=f.user_id
 order by f.updated_at desc, f.user_id, f.survey_version;
end;
$$;
revoke all on function public.radar_admin_feedback() from public, anon;
grant execute on function public.radar_admin_feedback() to authenticated;