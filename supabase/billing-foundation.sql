alter table public.opportunities add column if not exists deadline_precision text not null default 'timestamp' check(deadline_precision in ('timestamp','date'));
update public.opportunities set deadline_precision='date' where summary like '%Horário final não confirmado%';
create table private.internal_enrollment(email text primary key, full_name text not null, organization text not null, interests text[] not null, activated_at timestamptz);
-- Cadastro institucional executado diretamente no banco; não versionar dados pessoais.
create function private.activate_internal() returns trigger language plpgsql security definer set search_path='' as $$ declare r private.internal_enrollment%rowtype; begin
if new.email_confirmed_at is null then return new; end if;
select * into r from private.internal_enrollment where email=lower(new.email) and activated_at is null for update;
if not found then return new; end if;
insert into public.profiles(user_id,full_name,organization,entity_type,city,uf,website,interests) values(new.id,r.full_name,r.organization,'Empresa','Jaboatão dos Guararapes','PE','https://akillibrasil.com',r.interests) on conflict(user_id) do nothing;
insert into public.subscriptions(user_id,plan,status,period,access_until) values(new.id,'estrategico','active','monthly',now()+interval '30 days') on conflict(user_id) do update set plan='estrategico',status='active',access_until=excluded.access_until;
update private.internal_enrollment set activated_at=now() where email=r.email;
return new;end $$;
revoke all on function private.activate_internal() from public,anon,authenticated;
create trigger radar_internal_confirm after insert or update of email_confirmed_at on auth.users for each row execute function private.activate_internal();
create table public.billing_invoices(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id) on delete cascade, plan text not null check(plan in ('essencial','estrategico','submissao','redacao','redacao_completa','integral')),period text not null check(period in ('monthly','semiannual','annual')),amount_cents bigint not null check(amount_cents>0),status text not null default 'pending' check(status in ('pending','issued','paid','cancelled','overdue')),external_reference uuid not null unique default gen_random_uuid(),provider_id text unique,checkout_url text,due_at timestamptz not null,paid_at timestamptz,created_at timestamptz not null default now(),check(status!='paid' or paid_at is not null),check(checkout_url is null or checkout_url like 'https://%'));
alter table public.billing_invoices enable row level security;
revoke all on public.billing_invoices from anon,authenticated;
grant select on public.billing_invoices to authenticated;
grant all on public.billing_invoices to service_role;
create policy own_invoices on public.billing_invoices for select to authenticated using(user_id=(select auth.uid()));
create table private.billing_email_outbox(id uuid primary key default gen_random_uuid(),invoice_id uuid not null references public.billing_invoices(id) on delete cascade,kind text not null check(kind in ('issued','reminder','overdue','paid')),scheduled_at timestamptz not null,status text not null default 'pending' check(status in ('pending','sent','failed')),attempts integer not null default 0,last_error text,sent_at timestamptz,unique(invoice_id,kind));
revoke all on private.internal_enrollment,private.billing_email_outbox from public,anon,authenticated;
